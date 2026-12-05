/**
 * Picks the LAN address that phones should use (for the QR code).
 * Skips virtual adapters (WSL, Hyper-V, Docker, VirtualBox, VMware, VPNs),
 * which matters a lot on Windows. Override with the HOST_IP environment variable.
 */
import os from 'node:os';

export interface LanAddress {
  name: string;
  address: string;
  score: number;
}

const VIRTUAL =
  /(vethernet|wsl|hyper-?v|docker|vmware|virtualbox|vbox|vmnet|veth|br-|bridge|virbr|tailscale|zerotier|hamachi|nordlynx|wireguard|\bwg\d|vpn|tap|tun|utun|ppp|loopback|bluetooth|npcap|teredo|isatap|default switch|awdl|llw|anpi|gif|stf)/i;

const PHYSICAL_HINT = /(wi-?fi|wlan|wireless|ethernet|^en\d|^eth\d|^wlp|^enp|^eno|local area connection)/i;

function scoreAddress(name: string, address: string): number {
  let score = 0;
  if (address.startsWith('192.168.')) score += 30;
  else if (address.startsWith('10.')) score += 20;
  else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) score += 10;
  else score += 5;
  if (PHYSICAL_HINT.test(name)) score += 15;
  // Common Hyper-V / Docker default ranges that slip through with odd names.
  if (/^172\.(17|18|19)\./.test(address)) score -= 8;
  // VirtualBox's default host-only range. Its adapter is often just called "Ethernet" on Windows,
  // so the name filter above misses it; phones can never reach this address.
  if (address.startsWith('192.168.56.')) score -= 40;
  return score;
}

export function listLanAddresses(
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces(),
): LanAddress[] {
  const out: LanAddress[] = [];
  for (const [name, infos] of Object.entries(interfaces)) {
    if (!infos || VIRTUAL.test(name)) continue;
    for (const info of infos) {
      const family = String(info.family);
      if (info.internal || (family !== 'IPv4' && family !== '4')) continue;
      if (info.address.startsWith('169.254.')) continue; // link-local: no DHCP
      out.push({ name, address: info.address, score: scoreAddress(name, info.address) });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/** The address for the QR code: HOST_IP if set, else the best LAN address, else localhost. */
export function pickHost(env: NodeJS.ProcessEnv = process.env): { host: string; alternatives: LanAddress[]; manual: boolean } {
  const all = listLanAddresses();
  const manual = env.HOST_IP?.trim();
  if (manual) return { host: manual, alternatives: all.filter((a) => a.address !== manual), manual: true };
  const [best, ...rest] = all;
  return { host: best?.address ?? 'localhost', alternatives: rest, manual: false };
}
