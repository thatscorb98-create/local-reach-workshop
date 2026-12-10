import { useMemo, useRef, useState } from 'react';
import type { Lead, OfferId } from '../lib/types';
import { offersConfig, scoreLead, scoringConfig } from '../lib/scoring';
import { mergeLeads } from '../lib/store';
import { useAppState } from '../lib/useStore';
import { LeadCard } from '../components/LeadCard';
import { LeadDetail } from '../components/LeadDetail';
import { EmptyState, Field, Modal, Notice } from '../components/ui';
import { autoMap, csvFields, leadsFromCsv, parseCsv } from '../lib/csv';

type SortKey = 'score' | 'reviews' | 'distance';

export function LeadsPage({ openId }: { openId?: string }) {
  const state = useAppState();
  const [query, setQuery] = useState('');
  const [offer, setOffer] = useState<'all' | OfferId>('all');
  const [need, setNeed] = useState('all');
  const [band, setBand] = useState('all');
  const [hasEmail, setHasEmail] = useState(false);
  const [hasPhone, setHasPhone] = useState(false);
  const [neighborhood, setNeighborhood] = useState('all');
  const [maxDistance, setMaxDistance] = useState('any');
  const [sort, setSort] = useState<SortKey>('score');
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const neighborhoods = useMemo(() => [...new Set(state.leads.map((l) => l.neighborhood))].sort(), [state.leads]);

  const scored = useMemo(
    () => state.leads.map((lead) => ({ lead, result: scoreLead(lead, state.weights) })),
    [state.leads, state.weights],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = scored.filter(({ lead, result }) => {
      if (q && !`${lead.business} ${lead.category} ${lead.neighborhood} ${lead.address}`.toLowerCase().includes(q)) return false;
      if (offer !== 'all' && result.bestOffer.id !== offer) return false;
      if (band !== 'all' && result.band.id !== band) return false;
      if (hasEmail && !lead.email) return false;
      if (hasPhone && !lead.phone) return false;
      if (neighborhood !== 'all' && lead.neighborhood !== neighborhood) return false;
      if (maxDistance !== 'any' && (lead.distanceMiles ?? 9999) > Number(maxDistance)) return false;
      if (need !== 'all') {
        if (need === 'website' && lead.website.status === 'ok') return false;
        if (need === 'reviews' && (lead.google.unansweredReviews ?? 0) < scoringConfig.thresholds.manyUnanswered) return false;
        if (need === 'social' && lead.social.platforms.length && (lead.social.lastPostDays ?? 0) <= 90) return false;
        if (need === 'design' && lead.branding.logo && (lead.branding.photos ?? 0) >= scoringConfig.thresholds.fewPhotos) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (sort === 'reviews') return (b.lead.google.reviews ?? -1) - (a.lead.google.reviews ?? -1);
      if (sort === 'distance') return (a.lead.distanceMiles ?? 9999) - (b.lead.distanceMiles ?? 9999);
      return b.result.score - a.result.score;
    });
    return list;
  }, [scored, query, offer, need, band, hasEmail, hasPhone, neighborhood, maxDistance, sort]);

  const openLead = openId ? state.leads.find((l) => l.id === openId) : undefined;
  const activeFilters = [offer !== 'all', need !== 'all', band !== 'all', hasEmail, hasPhone, neighborhood !== 'all', maxDistance !== 'any'].filter(Boolean).length;

  function clearFilters() {
    setOffer('all');
    setNeed('all');
    setBand('all');
    setHasEmail(false);
    setHasPhone(false);
    setNeighborhood('all');
    setMaxDistance('any');
  }

  return (
    <div className="page" style={{ paddingTop: 14 }}>
      <div className="page-head" style={{ marginBottom: 10 }}>
        <div>
          <div className="eyebrow">Leads</div>
          <h1>All {state.leads.length} businesses.</h1>
          <p className="sub">Ranked by score. Open a card for the full breakdown, the offer rule and how to reach them.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => setImporting(true)}>
            Import CSV
          </button>
        </div>
      </div>

      {importMsg ? (
        <Notice tone="ok">
          <span>{importMsg}</span>
        </Notice>
      ) : null}

      <div className="toolbar">
        <div className="toolbar-inner">
          <div className="toolbar-row">
            <div className="search-wrap">
              <span className="search-icon">⌕</span>
              <input
                className="input"
                placeholder="Search business, category, street…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search leads"
              />
            </div>
            <select className="select filter-select" value={offer} onChange={(e) => setOffer(e.target.value as typeof offer)} aria-label="Best offer">
              <option value="all">Any offer</option>
              {offersConfig.offers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <select className="select filter-select" value={need} onChange={(e) => setNeed(e.target.value)} aria-label="Need">
              <option value="all">Any need</option>
              <option value="website">Needs website</option>
              <option value="reviews">Unanswered reviews</option>
              <option value="social">Dormant social</option>
              <option value="design">Thin branding</option>
            </select>
            <select className="select filter-select" value={band} onChange={(e) => setBand(e.target.value)} aria-label="Score band">
              <option value="all">Any score</option>
              {scoringConfig.bands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label} ({b.min}–{b.max})
                </option>
              ))}
            </select>
          </div>
          <div className="toolbar-row">
            <select className="select filter-select" value={neighborhood} onChange={(e) => setNeighborhood(e.target.value)} aria-label="Neighbourhood">
              <option value="all">Any neighbourhood</option>
              {neighborhoods.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <select className="select filter-select" value={maxDistance} onChange={(e) => setMaxDistance(e.target.value)} aria-label="Distance">
              <option value="any">Any distance</option>
              <option value="3">Within 3 mi</option>
              <option value="5">Within 5 mi</option>
              <option value="10">Within 10 mi</option>
              <option value="15">Within 15 mi</option>
            </select>
            <label className="check">
              <input type="checkbox" checked={hasEmail} onChange={(e) => setHasEmail(e.target.checked)} />
              Has email
            </label>
            <label className="check">
              <input type="checkbox" checked={hasPhone} onChange={(e) => setHasPhone(e.target.checked)} />
              Has phone
            </label>
            <select className="select filter-select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort">
              <option value="score">Sort: score</option>
              <option value="reviews">Sort: reviews</option>
              <option value="distance">Sort: distance</option>
            </select>
            {activeFilters || query ? (
              <button
                className="btn ghost sm"
                onClick={() => {
                  clearFilters();
                  setQuery('');
                }}
              >
                Clear
              </button>
            ) : null}
          </div>
          <div className="results-line">
            <strong style={{ color: 'var(--ink-2)' }}>{filtered.length}</strong> of {state.leads.length} leads
            {activeFilters ? <span>· {activeFilters} filters on</span> : null}
            <span>· base {scoringConfig.base.label}</span>
          </div>
        </div>
      </div>

      {state.leads.length === 0 ? (
        <EmptyState
          title="No leads loaded yet"
          action={
            <button className="btn primary" onClick={() => setImporting(true)}>
              Import a CSV
            </button>
          }
        >
          Run <span className="mono">npm run find:leads</span> to search the day’s markets through a provider layer — DuckDuckGo first, Tavily only when a key is set, Bing last, and the open map as a top-up, so no key is needed — and write real businesses to{' '}
          <span className="mono">public/data/leads.json</span>, or import a spreadsheet here. Nothing is made up to fill the space.
        </EmptyState>
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No leads match those filters"
          action={
            <button className="btn" onClick={() => { clearFilters(); setQuery(''); }}>
              Clear filters
            </button>
          }
        >
          Try a wider distance, a different neighbourhood, or turn off “has email”. The full list has {state.leads.length} leads.
        </EmptyState>
      ) : (
        <div className="lead-grid">
          {filtered.map(({ lead, result }) => (
            <LeadCardWithBand key={lead.id} lead={lead} score={result.score} bandLabel={result.band.label} />
          ))}
        </div>
      )}

      <div className="card" style={{ marginTop: 20 }}>
        <div className="row spread">
          <div>
            <div className="eyebrow">Data</div>
            <p className="small">
              {state.leads.filter((l) => l.source === 'search').length} found by search · {state.leads.filter((l) => l.source === 'csv').length} from CSV ·{' '}
              {state.leads.filter((l) => l.source === 'supabase').length} from Supabase
            </p>
            <p className="small muted" style={{ marginTop: 3 }}>
              {state.loadSource ? `Loaded from ${state.loadSource === 'supabase' ? 'Supabase' : 'public/data/leads.json'}. ` : ''}
              Notes, builds and call notes are saved in this browser. A CSV import merges by business name and keeps them.
            </p>
          </div>
          <button className="btn" onClick={() => setImporting(true)}>
            Import CSV
          </button>
        </div>
      </div>

      {openLead ? <LeadDetail lead={openLead} onClose={() => (window.location.hash = '#/leads')} /> : null}
      {importing ? <CsvImportModal onClose={() => setImporting(false)} onDone={(msg) => { setImportMsg(msg); setImporting(false); }} /> : null}
    </div>
  );
}

function LeadCardWithBand({ lead, score, bandLabel }: { lead: Lead; score: number; bandLabel: string }) {
  return <LeadCard lead={lead} />;
}

function CsvImportModal({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');

  async function readFile(file: File) {
    setError(null);
    const text = await file.text();
    const parsed = parseCsv(text);
    if (!parsed.headers.length) {
      setError('That file has no header row.');
      return;
    }
    setFileName(file.name);
    setHeaders(parsed.headers);
    setRows(parsed.rows);
    setMapping(autoMap(parsed.headers));
  }

  function runImport() {
    if (!mapping.business) {
      setError('Choose the column that holds the business name.');
      return;
    }
    const { leads, skipped } = leadsFromCsv(rows, headers, mapping);
    if (!leads.length) {
      setError('No rows had a business name.');
      return;
    }
    mergeLeads(leads, 'csv');
    onDone(`Merged ${leads.length} leads from ${fileName}.${skipped ? ` ${skipped} rows skipped (no business name).` : ''} They are marked as CSV leads.`);
  }

  return (
    <Modal title="Import a CSV" subtitle="Drop a spreadsheet export. Map the columns once, then the rows merge into your list and save in this browser." onClose={onClose}>
      <div className="stack">
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void readFile(f);
          }}
        />
        <button className="btn wide" onClick={() => fileRef.current?.click()}>
          {fileName ? `Change file (${fileName})` : 'Choose a CSV file'}
        </button>
        <p className="small muted">
          A header row is required. Only the business name is required. Missing details are left blank and scored as unknown. No key is
          needed. Data stays in this browser.
        </p>

        {error ? <Notice tone="bad">{error}</Notice> : null}

        {headers.length ? (
          <>
            <div className="row spread">
              <div className="label">Map columns</div>
              <span className="small muted">
                {rows.length} rows found
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
              {csvFields.map((f) => (
                <Field key={f.key} label={'required' in f && f.required ? `${f.label} *` : f.label}>
                  <select className="select" value={mapping[f.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value })}>
                    <option value="">— skip —</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    {headers.slice(0, 5).map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 3).map((r, i) => (
                    <tr key={i}>
                      {headers.slice(0, 5).map((h, j) => (
                        <td key={h}>{r[j]}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button className="btn primary" onClick={runImport}>
              Merge {rows.length} rows
            </button>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
