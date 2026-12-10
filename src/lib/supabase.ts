export async function loadSupabaseLeads(): Promise<Lead[]> {
  const res = await fetch(`${URL_BASE}/rest/v1/leads?select=*&order=fetched_at.desc&limit=1000`, {
    headers: { apikey: ANON_KEY, authorization: `Bearer ${ANON_KEY}`, accept: 'application/json' },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Supabase ${res.status}${body ? `: ${body.slice(0, 160)}` : ''}`);
  }
