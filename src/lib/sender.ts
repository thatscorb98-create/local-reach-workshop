export interface SenderStatus {
  available: boolean;
  provider: 'agentmail' | 'resend' | 'smtp' | null;
  from: string | null;
  replyTo: string | null;
  dailyCap: number;
  missing: string[];
  note?: string;
}

export interface SendResult {
  ok: boolean;
  error?: string;
  id?: string;
  provider?: string;
}

export async function getSenderStatus(): Promise<SenderStatus> {
  try {
    const res = await fetch('/api/sender-status', { headers: { accept: 'application/json' } });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !type.includes('application/json')) throw new Error('no local sender');
    return (await res.json()) as SenderStatus;
  } catch {
    return {
      available: false,
      provider: null,
      from: null,
      replyTo: null,
      dailyCap: 50,
      missing: ['No local sender found'],
      note: 'Open the site with `npm run send` on your computer. That starts the local sender and serves the site.',
    };
  }
}

export async function sendEmail(payload: { to: string; subject: string; text: string; leadId: string }): Promise<SendResult> {
  try {
    const res = await fetch('/api/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as SendResult;
    return data;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}
