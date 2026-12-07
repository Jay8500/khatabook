import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../core/services/supabase.service';

interface SupportTicket {
  id: string;
  title: string;
  status: string;
  created_at: string;
  replies: { at: string; by: string; text: string; mine: boolean }[];
  history: { at: string; kind: string; to: string }[];
  files: { name: string; url: string }[];
}

const STATUS: Record<string, string> = {
  open: 'Received', in_progress: 'Working on it', in_review: 'Checking the fix', blocked: 'Waiting', done: 'Fixed',
};

/**
 * "?" button in the header + help panel. Problems go to the Spread Apps help
 * desk (Circles, project "Khata support") as the signed-in shop owner; replies
 * and status show here. Khata logins are phone-only, so this stays in-app
 * instead of opening Circles.
 */
@Component({
  selector: 'app-help-desk',
  imports: [FormsModule, DatePipe],
  template: `
    <button
      type="button"
      class="grid size-9 place-items-center rounded-full border border-border bg-background hover:bg-primary hover:text-on-primary"
      aria-label="Help"
      title="Report a problem"
      (click)="toggle()"
    >
      <svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <circle cx="12" cy="12" r="9.5" />
        <path d="M9.4 9.3a2.7 2.7 0 0 1 5.2.9c0 1.8-2.6 2.4-2.6 3.9" />
        <path d="M12 17.2h.01" />
      </svg>
    </button>

    @if (open()) {
      <div class="fixed inset-0 z-40 bg-black/30" (click)="toggle()"></div>
      <aside class="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col bg-surface shadow-2xl pt-[env(safe-area-inset-top)]">
        <div class="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <p class="font-bold">Help</p>
            <p class="text-xs text-muted">Tell us what went wrong. We reply here.</p>
          </div>
          <button type="button" class="rounded-full px-3 py-1 text-xl text-muted" (click)="toggle()" aria-label="Close">×</button>
        </div>

        <div class="flex gap-1 border-b border-border p-2">
          <button type="button" class="flex-1 rounded-full py-1.5 text-sm font-medium" [class]="tab() === 'new' ? 'bg-primary text-on-primary' : 'text-muted'" (click)="tab.set('new')">Report a problem</button>
          <button type="button" class="flex-1 rounded-full py-1.5 text-sm font-medium" [class]="tab() === 'mine' ? 'bg-primary text-on-primary' : 'text-muted'" (click)="showMine()">
            My requests @if (tickets().length) { ({{ tickets().length }}) }
          </button>
        </div>

        <div class="flex-1 overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          @if (tab() === 'new') {
            <label class="mb-1 block text-sm font-medium" for="hd-sum">What went wrong?</label>
            <input id="hd-sum" class="w-full rounded-xl border border-border bg-background px-3 py-2.5" [(ngModel)]="summary" maxlength="140" placeholder="e.g. Bill not printing" />
            <label class="mt-3 mb-1 block text-sm font-medium" for="hd-det">More details <span class="text-muted">(optional)</span></label>
            <textarea id="hd-det" rows="4" class="w-full rounded-xl border border-border bg-background px-3 py-2.5" [(ngModel)]="details" maxlength="5000" placeholder="What did you do, and what happened?"></textarea>

            <label class="mt-3 flex cursor-pointer items-center gap-2 text-sm text-primary">
              <input type="file" class="sr-only" accept="image/*,application/pdf" multiple (change)="pick($event)" />
              📎 Add screenshot / photo
            </label>
            @for (f of files(); track $index) {
              <p class="mt-1 flex items-center gap-2 text-xs text-muted">{{ f.name }} <button type="button" class="text-error" (click)="unpick($index)">remove</button></p>
            }

            @if (error()) { <p class="mt-3 text-sm text-error">{{ error() }}</p> }
            @if (sent()) { <p class="mt-3 text-sm text-success">Sent! You'll see our reply under My requests.</p> }

            <button type="button" class="mt-4 w-full rounded-xl bg-primary py-3 font-semibold text-on-primary disabled:opacity-60" [disabled]="busy()" (click)="send()">
              {{ busy() ? 'Sending…' : 'Send' }}
            </button>
          } @else {
            @if (loading()) {
              <p class="text-sm text-muted">Loading…</p>
            } @else if (!tickets().length) {
              <p class="text-sm text-muted">No requests yet.</p>
            }
            @for (t of tickets(); track t.id) {
              <div class="mb-3 rounded-2xl border border-border p-3">
                <button type="button" class="flex w-full items-start gap-2 text-left" (click)="openId.set(openId() === t.id ? null : t.id)">
                  <span class="flex-1">
                    <span class="block font-semibold">{{ short(t.title) }}</span>
                    <span class="text-xs text-muted">{{ t.created_at | date: 'd MMM, h:mm a' }} · {{ t.replies.length }} {{ t.replies.length === 1 ? 'reply' : 'replies' }}</span>
                  </span>
                  <span class="rounded-full px-2 py-0.5 text-xs font-semibold" [class]="t.status === 'done' ? 'bg-success/15 text-success' : 'bg-primary/15 text-primary'">{{ label(t.status) }}</span>
                </button>

                @if (openId() === t.id) {
                  <div class="mt-3 space-y-1 border-t border-border pt-3">
                    @for (h of t.history; track $index) {
                      <p class="flex text-xs text-muted"><span class="flex-1">• {{ h.kind === 'created' ? 'Received' : label(h.to) }}</span>{{ h.at | date: 'd MMM, h:mm a' }}</p>
                    }
                  </div>
                  @for (f of t.files; track $index) {
                    <a class="mt-2 block text-xs text-primary underline" [href]="f.url" target="_blank" rel="noopener">📎 {{ f.name || 'File' }}</a>
                  }
                  @for (r of t.replies; track $index) {
                    <div class="mt-2 rounded-xl p-2.5 text-sm" [class]="r.mine ? 'bg-background' : 'bg-primary/10'">
                      <p class="text-xs font-semibold">{{ r.mine ? 'You' : r.by }} <span class="font-normal text-muted">{{ r.at | date: 'd MMM, h:mm a' }}</span></p>
                      <p class="whitespace-pre-wrap">{{ r.text }}</p>
                    </div>
                  }
                  @if (t.status !== 'done') {
                    <div class="mt-2 flex gap-2">
                      <input class="flex-1 rounded-full border border-border bg-background px-3 py-2 text-sm" [(ngModel)]="replyText" placeholder="Add a message…" (keyup.enter)="reply(t)" />
                      <button type="button" class="rounded-full bg-primary px-4 text-sm font-semibold text-on-primary" (click)="reply(t)">Send</button>
                    </div>
                  }
                }
              </div>
            }
          }
        </div>
      </aside>
    }
  `,
})
export class HelpDesk {
  private readonly sb = inject(SupabaseService);

  protected readonly open = signal(false);
  protected readonly tab = signal<'new' | 'mine'>('new');
  protected readonly busy = signal(false);
  protected readonly sent = signal(false);
  protected readonly error = signal('');
  protected readonly files = signal<File[]>([]);
  protected readonly tickets = signal<SupportTicket[]>([]);
  protected readonly loading = signal(false);
  protected readonly openId = signal<string | null>(null);
  protected summary = '';
  protected details = '';
  protected replyText = '';

  private get circles() {
    return this.sb.requireClient().schema('circles');
  }

  toggle() {
    this.open.set(!this.open());
    if (this.open()) {
      this.sent.set(false);
      this.error.set('');
      void this.load();
    }
  }

  showMine() {
    this.tab.set('mine');
    void this.load();
  }

  label(s: string) {
    return STATUS[s] ?? s;
  }

  short(title: string) {
    return title.replace(/^\[[^\]]+\]\s*/, '');
  }

  pick(e: Event) {
    const input = e.target as HTMLInputElement;
    this.files.set([...this.files(), ...Array.from(input.files ?? [])].slice(0, 5));
    input.value = '';
  }

  unpick(i: number) {
    this.files.set(this.files().filter((_, n) => n !== i));
  }

  async load() {
    this.loading.set(true);
    try {
      const { data, error } = await this.circles.rpc('my_support_tickets', { p_app: 'khata' });
      if (error) throw error;
      this.tickets.set((data ?? []) as SupportTicket[]);
    } catch {
      /* the list just stays empty */
    } finally {
      this.loading.set(false);
    }
  }

  async send() {
    this.error.set('');
    this.sent.set(false);
    if (this.summary.trim().length < 3) {
      this.error.set('Tell us in a few words what went wrong.');
      return;
    }
    this.busy.set(true);
    try {
      const { data: id, error } = await this.circles.rpc('report_problem', {
        p_app: 'khata',
        p_summary: this.summary.trim(),
        p_details: this.details.trim() || null,
        p_page_url: location.href,
      });
      if (error) throw error;
      for (const f of this.files()) await this.attach(id as string, f);
      this.summary = '';
      this.details = '';
      this.files.set([]);
      this.sent.set(true);
      await this.load();
    } catch (e) {
      this.error.set((e as Error)?.message || 'Could not send. Please try again.');
    } finally {
      this.busy.set(false);
    }
  }

  async reply(t: SupportTicket) {
    const text = this.replyText.trim();
    if (!text) return;
    const { error } = await this.circles.rpc('reply_support_ticket', { p_ticket: t.id, p_text: text });
    if (!error) {
      t.replies.push({ at: new Date().toISOString(), by: 'You', text, mine: true });
      this.replyText = '';
    }
  }

  private async attach(ticketId: string, file: File) {
    if (file.size > 10 * 1024 * 1024) throw new Error('Files up to 10 MB, please.');
    const client = this.sb.requireClient();
    const safe = file.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80) || 'file';
    const path = `${ticketId}/${Date.now()}-${safe}`;
    const { error: upErr } = await client.storage.from('circles-ticket-attachments').upload(path, file, { contentType: file.type || undefined });
    if (upErr) throw upErr;
    const url = client.storage.from('circles-ticket-attachments').getPublicUrl(path).data.publicUrl;
    const { error } = await this.circles.rpc('attach_support_file', {
      p_ticket: ticketId, p_url: url, p_name: file.name, p_type: file.type || null, p_size: file.size,
    });
    if (error) throw error;
  }
}
