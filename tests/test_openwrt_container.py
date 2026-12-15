"""End-to-end read test against a real OpenWrt 25.12 container.

Skipped unless docker, ssh, ssh-keygen and the openwrt/rootfs:x86-64-25.12.0 image
are present (CI skips it). It installs the collector gate with the generated
installer, runs every read the dashboard makes, checks that the key refuses other
commands, and checks that a delegated IPv6 prefix and the LAN prefix assignments
from `network.interface dump` reach the snapshot. The config file of the checkout
is never read or written.
"""
import shutil
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from backend import collector
from backend.dhcp import collect_dhcp
from backend.firewall import collect_firewall
from backend.router_access import installer_script

IMAGE = 'openwrt/rootfs:x86-64-25.12.0'
NAME = 'cf-core-e2e'
NETWORK = 'cf-core-e2e'
SUBNET = '172.30.79.0/24'
ADDRESS = '172.30.79.2'


def docker(*args, check=True, stdin=None):
    done = subprocess.run(['docker', *args], input=stdin, capture_output=True, text=True, timeout=120)
    if check and done.returncode:
        raise RuntimeError(f"docker {' '.join(args[:2])} failed: {done.stderr.strip()}")
    return done.stdout


def ready():
    if not all(shutil.which(tool) for tool in ('docker', 'ssh', 'ssh-keygen', 'ssh-keyscan')):
        return False
    try:
        return subprocess.run(['docker', 'image', 'inspect', IMAGE], capture_output=True, timeout=20).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


@unittest.skipUnless(ready(), f'needs docker, ssh tools and the {IMAGE} image')
class OpenWrtContainerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        docker('rm', '-f', NAME, check=False)
        docker('network', 'rm', NETWORK, check=False)
        docker('network', 'create', '--subnet', SUBNET, NETWORK)
        cls.addClassCleanup(docker, 'network', 'rm', NETWORK, check=False)
        cls.addClassCleanup(docker, 'rm', '-f', NAME, check=False)
        docker('run', '-d', '--privileged', '--name', NAME, '--network', NETWORK, '--ip', ADDRESS, IMAGE, '/sbin/init')
        deadline = time.time() + 60
        while 'dropbear' not in docker('exec', NAME, 'ps', check=False):
            if time.time() > deadline:
                raise RuntimeError('dropbear did not start in the container')
            time.sleep(1)
        # netifd owns eth0, so give lan Docker's address. A static ip6prefix stands in for a
        # prefix delegated by the ISP. Password logins are off, as on a locked-down router:
        # a blank root password would otherwise let any SSH client in.
        docker('exec', NAME, 'sh', '-c',
               f'uci set network.lan.device=eth0; uci set network.lan.ipaddr={ADDRESS}; '
               'uci set network.lan.netmask=255.255.255.0; uci set network.globals.ula_prefix=fd12:3456:789a::/48; '
               'uci set network.lan.ip6assign=64; uci set network.lan.ip6prefix=2001:db8:aa00::/56; '
               'uci commit network; uci set dropbear.main.PasswordAuth=off; uci set dropbear.main.RootPasswordAuth=off; '
               'uci commit dropbear; mkdir -p /tmp/sysinfo; echo "OpenWrt test container" > /tmp/sysinfo/model; '
               '/etc/init.d/network restart; /etc/init.d/rpcd restart; /etc/init.d/dropbear restart')
        cls.tmp = Path(tempfile.mkdtemp())
        cls.addClassCleanup(shutil.rmtree, cls.tmp, ignore_errors=True)
        key = cls.tmp / 'key'
        subprocess.run(['ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', str(key)], check=True)
        known = cls.tmp / 'known_hosts'
        deadline = time.time() + 60
        while not known.exists() or 'ssh-ed25519' not in known.read_text():
            if time.time() > deadline:
                raise RuntimeError('router SSH did not come up')
            keys = subprocess.run(['ssh-keyscan', '-T', '2', '-t', 'ed25519', ADDRESS], capture_output=True, text=True)
            known.write_text(keys.stdout)
            time.sleep(1)
        docker('exec', '-i', NAME, 'sh', '-s', stdin=installer_script((cls.tmp / 'key.pub').read_text()))
        cls.cfg = dict(mode='live', host=ADDRESS, username='root', identity_file=str(key), collect_ports=True,
                       collect_ipv6=True)
        real = collector.ssh_args
        patcher = mock.patch.object(
            collector, 'ssh_args',
            lambda cfg: real(cfg)[:1] + ['-o', f'UserKnownHostsFile={known}'] + real(cfg)[1:])
        patcher.start()
        cls.addClassCleanup(patcher.stop)

    def test_every_read_passes_through_the_gate(self):
        snapshot = collector.collect(self.cfg)
        self.assertEqual(snapshot['router']['model'], 'OpenWrt test container')
        self.assertEqual(snapshot['router']['release'], '25.12.0')
        self.assertTrue(snapshot['ipv6_neighbors']['verified'], snapshot['ipv6_neighbors'])
        self.assertIsNone(snapshot['ipv6_neighbors']['error'])
        self.assertTrue(collect_firewall(self.cfg)['active']['rules'])
        self.assertIn('pools', collect_dhcp(self.cfg))

    def test_lan_ipv6_prefix_and_assignments(self):
        lan = next(i for i in collector.collect(self.cfg)['interfaces'] if i['name'] == 'lan')
        self.assertEqual([p['prefix'] for p in lan['ipv6_prefixes']], ['2001:db8:aa00::/56'])
        self.assertEqual(lan['ipv6_prefixes'][0]['assigned'], {'lan': '2001:db8:aa00::/64'})
        self.assertIn('2001:db8:aa00::/64', lan['ipv6_assigned'])
        self.assertIn('fd12:3456:789a::/64', lan['ipv6_assigned'])

    def test_key_refuses_other_commands(self):
        done = subprocess.run(collector.ssh_args(self.cfg) + ['id'], capture_output=True, text=True, timeout=25)
        self.assertEqual(done.returncode, 126, done.stdout + done.stderr)
        self.assertIn('command denied', done.stderr)


if __name__ == '__main__':
    unittest.main()
