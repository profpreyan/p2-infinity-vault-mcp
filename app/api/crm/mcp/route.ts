import { createMcpHandler } from 'mcp-handler';
import { z } from 'zod';

// CRM MCP. The connector URL carries ?key=<token>; the key is passed straight to the
// password-checked Supabase RPCs (crm_list / crm_upsert / crm_archive / crm_delete), so this server stores no secret.
const SB = 'https://oyehwvvpsdpkhpbtoylb.supabase.co';
const ANON = 'sb_publishable_HEY-CuAb3JqyaXmWlzrakg_3CfjZAqD';
const STAGES = ['Lead', 'Contacted', 'Meeting', 'Proposal Sent', 'Negotiation', 'Won', 'Lost'] as const;
const FIELDS = ['name', 'company', 'email', 'phone', 'source', 'service', 'stage', 'value', 'next_action', 'next_date', 'notes',
  'priority', 'segment', 'instagram', 'linkedin', 'location', 'scale', 'last_activity', 'ai_stance', 'fit', 'verified_on', 'lead_no'];

async function rpc(key: string, fn: string, args: Record<string, unknown> = {}) {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ pw: key, ...args }),
    cache: 'no-store',
  });
  const t = await r.text();
  if (!r.ok) throw new Error(t.includes('unauthorized') ? 'Unauthorized: bad or missing ?key= in the connector URL' : t);
  return t ? JSON.parse(t) : null;
}

const text = (o: unknown) => ({ content: [{ type: 'text' as const, text: typeof o === 'string' ? o : JSON.stringify(o, null, 2) }] });
const brief = (r: any) => ({ id: r.id, lead_no: r.lead_no, name: r.name, company: r.company, stage: r.stage, priority: r.priority,
  segment: r.segment, instagram: r.instagram, email: r.email, location: r.location, next_action: r.next_action, next_date: r.next_date, value: r.value,
  ...(r.archived_at ? { archived_at: r.archived_at } : {}) });

async function find(key: string, ref: string) {
  const rows: any[] = await rpc(key, 'crm_list');
  const n = Number(ref);
  const hit = rows.find(r => r.id === ref) || (Number.isInteger(n) ? rows.find(r => r.lead_no === n) : undefined)
    || rows.filter(r => [r.company, r.name].some(v => (v || '').toLowerCase() === ref.toLowerCase()))[0];
  if (hit) return hit;
  const loose = rows.filter(r => [r.company, r.name, r.instagram].join(' ').toLowerCase().includes(ref.toLowerCase()));
  if (loose.length === 1) return loose[0];
  throw new Error(loose.length ? `Ambiguous "${ref}": ${loose.slice(0, 8).map(r => `${r.lead_no ?? r.id} ${r.company}`).join('; ')}` : `No prospect matches "${ref}"`);
}

const fieldsSchema = {
  name: z.string().optional().describe('Contact person (required when adding)'),
  company: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  source: z.string().optional(),
  service: z.string().optional(),
  stage: z.enum(STAGES).optional(),
  value: z.number().optional().describe('Deal value in USD'),
  next_action: z.string().optional(),
  next_date: z.string().optional().describe('YYYY-MM-DD'),
  notes: z.string().optional(),
  priority: z.enum(['A', 'B', 'C']).optional(),
  segment: z.string().optional(),
  instagram: z.string().optional(),
  linkedin: z.string().optional(),
  location: z.string().optional(),
  scale: z.string().optional(),
  last_activity: z.string().optional(),
  ai_stance: z.string().optional(),
  fit: z.string().optional(),
  verified_on: z.string().optional(),
  lead_no: z.number().int().optional(),
};

function build(key: string) {
  return createMcpHandler((server) => {
    server.tool('crm_list', 'List/search CRM prospects with filters. Returns brief records. Archived prospects are left out unless archived is true.', {
      query: z.string().optional().describe('Text search over name, company, IG, notes, location, segment'),
      stage: z.enum(STAGES).optional(), priority: z.enum(['A', 'B', 'C']).optional(),
      segment: z.string().optional().describe('Substring of segment, e.g. "manager", "label", "Production"'),
      due: z.boolean().optional().describe('Only open prospects with next_date today or earlier'),
      archived: z.boolean().optional().describe('true lists only the archive; default lists only active prospects'),
      limit: z.number().int().min(1).max(200).optional(),
    }, async ({ query, stage, priority, segment, due, archived = false, limit = 50 }) => {
      let rows: any[] = (await rpc(key, 'crm_list')).filter((r: any) => !!r.archived_at === archived);
      const today = new Date().toISOString().slice(0, 10);
      if (stage) rows = rows.filter(r => r.stage === stage);
      if (priority) rows = rows.filter(r => r.priority === priority);
      if (segment) rows = rows.filter(r => (r.segment || '').toLowerCase().includes(segment.toLowerCase()));
      if (due) rows = rows.filter(r => r.next_date && r.next_date <= today && !['Won', 'Lost'].includes(r.stage));
      if (query) { const q = query.toLowerCase(); rows = rows.filter(r => [r.name, r.company, r.instagram, r.notes, r.location, r.segment, r.email].join(' ').toLowerCase().includes(q)); }
      rows.sort((a, b) => (a.lead_no ?? 1e9) - (b.lead_no ?? 1e9));
      return text({ total: rows.length, prospects: rows.slice(0, limit).map(brief) });
    });

    server.tool('crm_get', 'Get the full record of one prospect by id, lead number, company or name.', {
      ref: z.string().describe('UUID, lead number (e.g. "42"), company or contact name'),
    }, async ({ ref }) => text(await find(key, ref)));

    server.tool('crm_add', 'Add a new prospect. Defaults: stage Lead, value 15000 USD.', fieldsSchema, async (f) => {
      if (!f.name && !f.company) throw new Error('name or company is required');
      const rec = { ...f, stage: f.stage ?? 'Lead', value: f.value ?? 15000, name: f.name || f.company };
      return text({ added: await rpc(key, 'crm_upsert', { rec }) });
    });

    server.tool('crm_update', 'Update fields of an existing prospect (only the fields given change). Use to move stage, log next action, add notes.', {
      ref: z.string().describe('UUID, lead number, company or contact name'),
      append_note: z.string().optional().describe('Text appended to notes with today\'s date'),
      ...fieldsSchema,
    }, async ({ ref, append_note, ...f }) => {
      const cur = await find(key, ref);
      const rec: any = { id: cur.id };
      for (const k of FIELDS) rec[k] = (f as any)[k] !== undefined ? (f as any)[k] : cur[k];
      if (append_note) rec.notes = [cur.notes, `[${new Date().toISOString().slice(0, 10)}] ${append_note}`].filter(Boolean).join('\n');
      return text({ updated: await rpc(key, 'crm_upsert', { rec }) });
    });

    server.tool('crm_archive', 'Move prospects to the archive, or restore them. Reversible; nothing is deleted.', {
      refs: z.array(z.string()).min(1).max(200).describe('UUIDs, lead numbers, company or contact names'),
      restore: z.boolean().optional().describe('true moves them back to active'),
    }, async ({ refs, restore = false }) => {
      const pids: string[] = [];
      for (const ref of refs) pids.push((await find(key, ref)).id);
      const rows: any[] = await rpc(key, 'crm_archive', { pids, archive: !restore });
      return text({ [restore ? 'restored' : 'archived']: rows.map(brief) });
    });

    server.tool('crm_delete', 'Permanently delete a prospect. Confirm with the user first.', {
      ref: z.string(), confirm: z.literal(true).describe('Must be true'),
    }, async ({ ref }) => {
      const cur = await find(key, ref);
      await rpc(key, 'crm_delete', { pid: cur.id });
      return text(`Deleted ${cur.lead_no ?? ''} ${cur.company} (${cur.name})`);
    });

    server.tool('crm_stats', 'Pipeline summary: counts and USD value by stage, priority and segment; follow-ups due. Covers active prospects; win rate also counts archived deals.', {}, async () => {
      const all: any[] = await rpc(key, 'crm_list');
      const rows = all.filter(r => !r.archived_at);
      const today = new Date().toISOString().slice(0, 10);
      const group = (k: string) => rows.reduce((m: any, r) => { const g = r[k] || '—'; m[g] ??= { count: 0, value: 0 }; m[g].count++; m[g].value += Number(r.value || 0); return m; }, {});
      const won = all.filter(r => r.stage === 'Won').length, lost = all.filter(r => r.stage === 'Lost').length;
      return text({ total: rows.length, archived: all.length - rows.length, by_stage: group('stage'), by_priority: group('priority'), by_segment: group('segment'),
        win_rate: won + lost ? Math.round(won / (won + lost) * 100) + '%' : null,
        follow_ups_due: rows.filter(r => r.next_date && r.next_date <= today && !['Won', 'Lost'].includes(r.stage)).map(brief) });
    });
  }, {}, { basePath: '/api/crm', maxDuration: 60, verboseLogs: false });
}

async function handle(req: Request) {
  const key = new URL(req.url).searchParams.get('key') || req.headers.get('x-crm-key') || '';
  if (!key) return new Response('Missing ?key=', { status: 401 });
  return build(key)(req);
}

export { handle as GET, handle as POST, handle as DELETE };
