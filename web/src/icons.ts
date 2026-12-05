/**
 * Line icons for problems, drawn in `currentColor` (the difficulty color).
 * 24x24 grid, 2px round strokes. Unknown names fall back to the emoji from the rules.
 */
import { escapeHtml } from './dom';

const ICONS: Record<string, string> = {
  // --- bugs
  NullPointerException: '<circle cx="12" cy="12" r="7"/><path d="M6 18 18 6"/>',
  Deadlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/><path d="M12 15v2"/>',
  'Memory leak': '<path d="M12 3c3 4.5 6 7.6 6 11a6 6 0 0 1-12 0c0-3.4 3-6.5 6-11z"/><path d="M9.5 15a2.5 2.5 0 0 0 2.5 2.5"/>',
  'Flaky test': '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="8.5" cy="8.5" r="1" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  'Merge conflict': '<circle cx="7" cy="5" r="2"/><circle cx="7" cy="19" r="2"/><circle cx="17" cy="9" r="2"/><path d="M7 7v10"/><path d="M17 11c0 4-10 2-10 6"/>',
  'Race condition': '<path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/>',
  'Off-by-one': '<path d="M4 8h6M7 5v6M4 15h6"/><path d="M15 7l3-2v14"/>',
  'Infinite loop': '<path d="M12 12c-2-2.7-3.5-4-5.5-4a4 4 0 0 0 0 8c2 0 3.5-1.3 5.5-4s3.5-4 5.5-4a4 4 0 0 1 0 8c-2 0-3.5-1.3-5.5-4z"/>',
  'Stack overflow': '<path d="M5 19h14M5 15h14M6 11h12"/><path d="M12 8V3M9.5 5.5 12 3l2.5 2.5"/>',
  'Broken build': '<path d="M3 8h18v12H3z"/><path d="M3 14h18M9 8v6M15 14v6"/><path d="M13 4l-2 4 3 2-2 4"/>',
  'Timezone bug': '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
  'Slow query': '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
  'CSS overflow': '<rect x="4" y="4" width="13" height="13" rx="1"/><path d="M10 10h10v10H10z" fill="currentColor" fill-opacity=".35"/>',
  'Encoding bug': '<path d="M12 3 21 12 12 21 3 12z"/><path d="M10 10a2 2 0 1 1 2.5 1.9c-.4.2-.5.5-.5 1.1"/><circle cx="12" cy="16" r=".6" fill="currentColor"/>',
  'Dependency hell': '<circle cx="12" cy="5" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><circle cx="12" cy="13" r="2"/><path d="M12 7v4M10.5 14.5 6.5 16.5M13.5 14.5l4 2M7 18h10"/>',
  Heisenbug: '<ellipse cx="12" cy="13" rx="5" ry="6" stroke-dasharray="3 2"/><path d="M12 7V4M9 5l-1-2M15 5l1-2M7 11H3M7 15H4M17 11h4M17 15h3"/>',
  'Unhandled promise': '<path d="M7 3h10M7 21h10"/><path d="M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9"/>',
  'Wrong locale': '<circle cx="12" cy="12" r="8"/><ellipse cx="12" cy="12" rx="3.5" ry="8"/><path d="M4 12h16"/>',
  'Cache miss': '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10h14V9"/><path d="M10 12l4 4M14 12l-4 4"/>',
  'Dead code': '<path d="M6 21V10a6 6 0 0 1 12 0v11z"/><path d="M12 8v7M9.5 10.5h5"/><path d="M3 21h18"/>',
  // --- malicious tasks
  'Drop production DB': '<ellipse cx="11" cy="6" rx="6" ry="2.5"/><path d="M5 6v11c0 1.4 2.7 2.5 6 2.5M17 6v6"/><path d="M15 15l5 5M20 15l-5 5"/>',
  'Email .env to a stranger': '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  'Force push to main': '<path d="M12 21V8M6 13l6-6 6 6"/><path d="M6 8l6-6 6 6"/>',
  'Disable all tests': '<circle cx="12" cy="12" r="8"/><path d="m8.5 12 2.5 2.5 4.5-5"/><path d="M5.5 18.5 18.5 5.5"/>',
  'Give admin to a stranger': '<circle cx="8" cy="12" r="4"/><path d="M12 12h9M17 12v3M20 12v2"/>',
  'Install sketchy package': '<path d="M12 3 20 7.5v9L12 21 4 16.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/><path d="M12 5.8v2.4"/>',
};

export function problemIcon(name: string, fallback: string): string {
  const body = ICONS[name];
  if (!body) return escapeHtml(fallback);
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
