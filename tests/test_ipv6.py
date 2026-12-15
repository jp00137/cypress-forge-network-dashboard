import copy
import json
import subprocess
import unittest
from unittest.mock import patch

from backend.collector import (COMMANDS, IPV6_COMMANDS, attach_ipv6, collect, ipv6_request_script, parse,
                               sample)
from backend.observations import changes
from backend.router_access import REQUESTS

DUMP = {'interface': [
    {'interface': 'wan', 'up': True, 'proto': 'dhcp', 'l3_device': 'eth0',
     'ipv4-address': [{'address': '192.0.2.2', 'mask': 24}]},
    {'interface': 'wan6', 'up': True, 'proto': 'dhcpv6', 'l3_device': 'eth0',
     'ipv6-address': [{'address': '2001:db8:ff00::2a7', 'mask': 128, 'preferred': 3000, 'valid': 6000}],
     'ipv6-prefix': [{'address': '2001:db8:7a1c::', 'mask': 56, 'preferred': 3000, 'valid': 6000, 'class': 'wan6',
                      'assigned': {'lan': {'address': '2001:db8:7a1c:10::', 'mask': 64}}}]},
    {'interface': 'lan', 'up': True, 'proto': 'static', 'l3_device': 'br-lan',
     'ipv4-address': [{'address': '192.168.1.1', 'mask': 24}],
     'ipv6-prefix-assignment': [{'address': '2001:db8:7a1c:10::', 'mask': 64,
                                 'local-address': {'address': '2001:db8:7a1c:10::1', 'mask': 64}}]},
]}

NEIGH6 = '\n'.join([
    'fe80::aabb:ccff:fedd:eeff dev br-lan lladdr aa:bb:cc:dd:ee:ff STALE',
    '2001:db8:7a1c:10::50 dev br-lan lladdr AA:BB:CC:DD:EE:FF REACHABLE',
    'fd4e:1c2a:9b30::50 dev br-lan lladdr aa:bb:cc:dd:ee:ff STALE',
    'fe80::1 dev eth0 lladdr 02:11:22:33:44:55 router STALE',
    '2001:db8:7a1c:10::99 dev br-lan  FAILED',
    'not-an-address dev br-lan lladdr aa:bb:cc:dd:ee:01 STALE',
    'fe80::2 dev br-lan lladdr zz:zz STALE',
])


def raw(now):
    return dict(board=json.dumps({'model': 'Meraki MX64', 'hostname': 'test', 'release': {'version': 'test'}}),
                system=json.dumps({'uptime': 300, 'load': [0, 0, 0], 'memory': {'total': 1000, 'available': 400}}),
                interfaces=json.dumps(DUMP),
                leases=f'{int(now + 1000)} aa:bb:cc:dd:ee:ff 192.168.1.2 laptop *',
                neighbors='192.168.1.2 dev br-lan lladdr aa:bb:cc:dd:ee:ff STALE',
                counters='')


class InterfaceTests(unittest.TestCase):
    def test_prefix_delegation_and_addresses_from_existing_dump(self):
        snap = parse(raw(1000), '192.168.1.1', 1000)
        ifaces = {i['name']: i for i in snap['interfaces']}
        self.assertEqual(ifaces['wan6']['addresses6'], ['2001:db8:ff00::2a7/128'])
        self.assertEqual(ifaces['wan6']['ipv6_prefixes'][0]['prefix'], '2001:db8:7a1c::/56')
        self.assertEqual(ifaces['wan6']['ipv6_prefixes'][0]['assigned'], {'lan': '2001:db8:7a1c:10::/64'})
        self.assertEqual(ifaces['lan']['ipv6_assigned'], ['2001:db8:7a1c:10::/64'])
        # IPv4 fields keep their meaning so add-ons and the DHCP view are unaffected.
        self.assertEqual(ifaces['lan']['addresses'], ['192.168.1.1'])
        self.assertEqual(ifaces['wan6']['addresses'], [])

    def test_malformed_ipv6_entries_are_ignored(self):
        dump = {'interface': [{'interface': 'x', 'ipv6-address': ['bad', {'mask': 64}],
                               'ipv6-prefix': [{'address': '2001:db8::', 'mask': 48, 'assigned': 'bad'}]}]}
        r = raw(1000)
        r['interfaces'] = json.dumps(dump)
        iface = parse(r, '192.168.1.1', 1000)['interfaces'][0]
        self.assertEqual(iface['addresses6'], [])
        self.assertEqual(iface['ipv6_prefixes'][0]['assigned'], {})


class NeighborTests(unittest.TestCase):
    def test_addresses_join_known_device_by_mac_sorted_by_scope(self):
        clients = [dict(id='aa:bb:cc:dd:ee:ff', mac='aa:bb:cc:dd:ee:ff', ip='192.168.1.2', name='laptop',
                        source='Neighbor table + DHCP', state='STALE', evidence='confirmed')]
        attach_ipv6(clients, NEIGH6)
        laptop = clients[0]
        self.assertEqual(laptop['ipv6'], ['2001:db8:7a1c:10::50', 'fd4e:1c2a:9b30::50', 'fe80::aabb:ccff:fedd:eeff'])
        self.assertEqual(laptop['ip'], '192.168.1.2')
        self.assertTrue(laptop['source'].endswith('+ IPv6'))
        # A device only seen over IPv6 is listed under its link-local address.
        upstream = next(c for c in clients if c['mac'] == '02:11:22:33:44:55')
        self.assertEqual(upstream['ip'], 'fe80::1')
        self.assertEqual(upstream['source'], 'IPv6 neighbor table')
        # FAILED entries, bad addresses and bad MACs name no device.
        self.assertEqual(len(clients), 2)

    def test_repeat_attach_is_idempotent(self):
        clients = []
        attach_ipv6(clients, NEIGH6)
        once = copy.deepcopy(clients)
        attach_ipv6(clients, NEIGH6)
        self.assertEqual(clients, once)


class CollectionTests(unittest.TestCase):
    CFG = {'username': 'root', 'host': '192.168.1.1', 'identity_file': '', 'collect_ipv6': True}

    def fake_run(self, ipv6_result):
        base = ''.join(f'\n__CF_{n}__\n{v}\n' for n, v in raw(1000).items())

        def run(args, **kwargs):
            if args[-1] == ipv6_request_script():
                return ipv6_result
            return subprocess.CompletedProcess(args, 0, base, '')
        return run

    def test_ipv6_read_is_a_separate_gate_request(self):
        self.assertIn(('ipv6', ipv6_request_script(), IPV6_COMMANDS), REQUESTS)
        self.assertEqual(IPV6_COMMANDS, {'neighbors6': 'ip -6 neigh show'})
        self.assertNotIn('ip -6', ' '.join(COMMANDS.values()))
        for word in ('flush', ' add', ' del', 'replace', 'change'):
            self.assertNotIn(word, ipv6_request_script())

    def test_success_marks_ipv6_verified(self):
        ok = subprocess.CompletedProcess([], 0, f'\n__CF_neighbors6__\n{NEIGH6}\n', '')
        with patch('backend.collector.subprocess.run', side_effect=self.fake_run(ok)):
            snap = collect(dict(self.CFG))
        self.assertEqual(snap['ipv6_neighbors'], dict(enabled=True, verified=True, error=None))
        self.assertTrue(any(c.get('ipv6') for c in snap['clients']))

    def test_refused_ipv6_read_keeps_base_observation(self):
        denied = subprocess.CompletedProcess([], 126, '', 'Cypress Forge: command denied (read-only collector key).')
        with patch('backend.collector.subprocess.run', side_effect=self.fake_run(denied)):
            snap = collect(dict(self.CFG))
        self.assertFalse(snap['ipv6_neighbors']['verified'])
        self.assertIn('connect-router', snap['ipv6_neighbors']['error'])
        self.assertEqual(snap['clients'][0]['ip'], '192.168.1.2')
        self.assertNotIn('command denied', json.dumps(snap))

    def test_off_by_default_and_makes_one_ssh_call(self):
        calls = []

        def run(args, **kwargs):
            calls.append(args[-1])
            return subprocess.CompletedProcess(args, 0, ''.join(f'\n__CF_{n}__\n{v}\n' for n, v in raw(1000).items()), '')
        with patch('backend.collector.subprocess.run', side_effect=run):
            snap = collect({**self.CFG, 'collect_ipv6': False})
        self.assertEqual(len(calls), 1)
        self.assertEqual(snap['ipv6_neighbors'], dict(enabled=False, verified=False, error=None))


class EventTests(unittest.TestCase):
    def test_prefix_change_is_a_warning_and_lifetimes_are_ignored(self):
        a = parse(raw(1000), '192.168.1.1', 1000)
        b = copy.deepcopy(a)
        wan6 = next(i for i in b['interfaces'] if i['name'] == 'wan6')
        wan6['ipv6_prefixes'][0]['valid'] = 10
        self.assertEqual([e for e in changes(a, b) if 'ipv6' in e['kind']], [])
        wan6['ipv6_prefixes'][0]['prefix'] = '2001:db8:9999::/56'
        events = [e for e in changes(a, b) if e['kind'] == 'ipv6_prefix_changed']
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]['severity'], 'warning')
        self.assertIn('2001:db8:7a1c::/56', events[0]['message'])

    def test_history_without_ipv6_fields_raises_no_events(self):
        a = parse(raw(1000), '192.168.1.1', 1000)
        old = copy.deepcopy(a)
        for i in old['interfaces']:
            for key in ('addresses6', 'ipv6_prefixes', 'ipv6_assigned'):
                i.pop(key)
        self.assertEqual([e for e in changes(old, a) if 'ipv6' in e['kind'] or e['kind'] == 'interface_address6'], [])


class SampleTests(unittest.TestCase):
    def test_demo_uses_documentation_prefixes_only(self):
        text = json.dumps(sample())
        self.assertIn('2001:db8:', text)
        import re
        for address in re.findall(r'[0-9a-f]{1,4}(?::[0-9a-f]{0,4})*::[0-9a-f:]*', text):
            self.assertTrue(address.startswith(('2001:db8', 'fd4e:', 'fe80:')), address)


if __name__ == '__main__':
    unittest.main()
