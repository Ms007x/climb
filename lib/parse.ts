// Quick add: turns "lunch 12.50" or "gym 6-7pm tomorrow" into a row for one table.
// Pure (no imports) so it runs under `node --test`.

export type Kind = 'Task' | 'Block' | 'Study' | 'Expense' | 'Meal' | 'Water' | 'Saving';
export const KINDS: Kind[] = ['Task', 'Block', 'Study', 'Expense', 'Meal', 'Water', 'Saving'];

export type Named = { id: string; name: string };
export type Parsed = {
  kind: Kind;
  table: string;
  row: Record<string, unknown>;
  fields: [string, string][];
  ok: boolean; // false when something required is missing
};

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_RE = /\b(?:next\s+)?(today|tonight|tomorrow|tmrw|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i;
// Groups: 1-3 "5pm"/"5:30 pm", 4-5 "17:30", 6-7 "at 5" / "at 6 30" (no am/pm: the next one coming).
const TIME_RE = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s?(am|pm)\b|\b(?:at\s+)?(\d{1,2}):(\d{2})\b|\bat\s+(\d{1,2})(?:[\s.](\d{2}))?\b/i;
const RANGE_RE = /\b(\d{1,2})(?::(\d{2}))?\s?(am|pm)?\s?[-–to]+\s?(\d{1,2})(?::(\d{2}))?\s?(am|pm)?\b/i;
const DUR_RE = /\b(\d+(?:\.\d+)?)\s?(h|hr|hrs|hour|hours|m|min|mins|minutes)\b/i;
// An amount: "1,200" and "1,00,000" are thousands, "12,50" and "12.50" decimals, "1.2k" thousands, "-500" negative.
const AMT = '(-)?(\\d{1,3}(?:,\\d{2})*,\\d{3}|\\d+)(?:[.,](\\d{1,2}))?\\s?(k)?';
const MONEY_END = new RegExp('[₹$€£]?\\s?' + AMT + '\\s*$', 'i');
const MONEY_SYM = new RegExp('[₹$€£]\\s?' + AMT, 'i');
const MONEY_ANY = new RegExp(AMT, 'i');
const amountOf = (m: RegExpMatchArray | null) =>
  !m ? 0 : (m[1] ? -1 : 1) * +(m[2].replace(/,/g, '') + '.' + (m[3] ?? '0')) * (m[4] ? 1000 : 1);
const COURSE_STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'intro', 'course', 'book', 'basics', 'guide']);
const REPEAT_RE = /\b(?:every\s?day|daily|each day|every weekday|weekdays|weekly|every week|monthly|every month|every(?=\s+(?:mon|tue|wed|thu|fri|sat|sun)))\b/i;
const JUNK = /\b(pizza|burger|fries|chips|soda|coke|cake|donut|candy|junk|kfc|mcdonald'?s?)\b/i;

export function guess(t: string): Kind {
  const s = t.toLowerCase();
  const when = DAY_RE.test(s) || TIME_RE.test(s);
  // Glasses drunk, not "water the plants", "water bill 500" or "drink water at 5pm".
  if (/\bwater\b|\bglass(es)?\b/.test(s) && !REPEAT_RE.test(s) && !when && !/\bbill\b|\bplants?\b|\bgarden\b|\blawn\b|[₹$€£]/.test(s)) return 'Water';
  if (/\bsaved?\b|\bsavings\b|\bput away\b|\bfund\b/.test(s)) return 'Saving';
  if (MONEY_SYM.test(s)) return 'Expense';
  if (/\bkcal\b|\bcal(orie)?s?\b|\bprotein\b/.test(s) || (/\b(breakfast|lunch|dinner|snack|ate|meal)\b/.test(s) && !/\d\s*k?\s*$/.test(s))) return 'Meal';
  if (DUR_RE.test(s)) return 'Study';
  if (/\b\d{1,2}(:\d{2})?\s?(am|pm)?\s?[-–]\s?\d{1,2}(:\d{2})?\s?(am|pm)?\b/.test(s)) return 'Block';
  if (when) return 'Task'; // "read chapter 5 tomorrow" is a plan, not study done now
  if (/\b(study|studied|read|revise|course|learn)\b/.test(s)) return 'Study';
  if (MONEY_END.test(s)) return 'Expense';
  return 'Task';
}

const cap = (w: string) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w);
const tidy = (s: string) => s.replace(/\s{2,}/g, ' ').replace(/^[\s,.-]+|[\s,.-]+$/g, '').trim();
const hhmm = (d: Date) => d.toTimeString().slice(0, 5);

export function dayLabel(d: Date, now: Date): string {
  const a = new Date(now); a.setHours(0, 0, 0, 0);
  const b = new Date(d); b.setHours(0, 0, 0, 0);
  const diff = Math.round((b.getTime() - a.getTime()) / 864e5);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return b.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** The date a day word points at, at 00:00 local. Weekday names mean the next one (today counts). */
function dayFrom(text: string, now: Date): Date | null {
  const m = text.match(DAY_RE);
  if (!m) return null;
  const w = m[1].toLowerCase();
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  if (w === 'tomorrow' || w === 'tmrw') d.setDate(d.getDate() + 1);
  else if (w !== 'today' && w !== 'tonight') d.setDate(d.getDate() + ((DAYS.indexOf(w.slice(0, 3)) - d.getDay() + 7) % 7 || (/^next/i.test(m[0]) ? 7 : 0)));
  return d;
}

function to24(h: number, ap?: string): number {
  if (!ap) return h;
  ap = ap.toLowerCase();
  if (ap === 'pm' && h < 12) return h + 12;
  if (ap === 'am' && h === 12) return 0;
  return h;
}

export function parse(text: string, kind: Kind, now: Date, ctx: { courses?: Named[]; goals?: Named[]; day?: Date } = {}): Parsed {
  const s = text.trim();
  const lower = s.toLowerCase();

  if (kind === 'Task') {
    const rm = s.match(REPEAT_RE)?.[0].toLowerCase().replace(/\s+/g, ' ');
    const repeat = !rm ? null : /day|daily/.test(rm) && !/weekday/.test(rm) ? 'daily' : /weekday/.test(rm) ? 'weekdays' : /month/.test(rm) ? 'monthly' : 'weekly';
    const tm = s.match(TIME_RE);
    const day = dayFrom(s, now);
    let due = day, badTime = false;
    if (tm) {
      due = due ?? new Date(new Date(now).setHours(0, 0, 0, 0));
      let h = tm[1] ? to24(+tm[1], tm[3]) : +(tm[4] ?? tm[6]);
      if (tm[6] && h >= 1 && h < 7) h += 12; // "at 5" means 5pm, like blocks do
      const min = +(tm[2] ?? tm[5] ?? tm[7] ?? 0);
      badTime = h > 23 || min > 59 || (!!tm[3] && +tm[1] > 12);
      due.setHours(h, min, 0, 0);
      // "at 5" with no am/pm: 5pm if 5am has already gone today.
      if (!tm[3] && h < 12 && due < now && new Date(due.getTime() + 12 * 36e5) > now) due.setHours(h + 12);
      if (!day && due < now) due.setDate(due.getDate() + 1);
    } else if (due) {
      due.setHours(/tonight/i.test(s) ? 21 : 18, 0, 0, 0);
      if (due < now) due = new Date(Math.min(now.getTime() + 36e5, new Date(now).setHours(23, 59, 0, 0))); // "today" said late
    }
    if (repeat && !due) { due = new Date(now); due.setHours(18, 0, 0, 0); } // a repeat needs a first date
    // A repeat's first date is the next one coming, on a weekday for "weekdays".
    for (let i = 0; repeat && due && i < 400 && (due < now || (repeat === 'weekdays' && [0, 6].includes(due.getDay()))); i++) {
      if (repeat === 'monthly') due.setMonth(due.getMonth() + 1);
      else due.setDate(due.getDate() + (repeat === 'weekly' ? 7 : 1));
    }
    const title = cap(tidy(s.replace(REPEAT_RE, '').replace(TIME_RE, '').replace(DAY_RE, '').replace(/\b(by|on|due)\s*$/i, '')));
    const remind = due ? new Date(due.getTime() - 36e5) : null;
    return {
      kind, table: 'tasks', ok: !!title && !badTime,
      row: { title, due_at: due?.toISOString() ?? null, remind_at: remind && remind > now ? remind.toISOString() : null, repeat },
      fields: [['Task', title || 'Type what to do'], ['Due', badTime ? 'Check the time' : due ? dayLabel(due, now) + ' ' + hhmm(due) : 'No date'], ['Remind me', remind && remind > now ? '1 hour before' : 'No reminder'], ...(repeat ? [['Repeats', REPEAT_LABEL[repeat]] as [string, string]] : [])]
    };
  }

  if (kind === 'Block') {
    const m = s.match(RANGE_RE);
    const day = dayFrom(s, now) ?? new Date(new Date(ctx.day ?? now).setHours(0, 0, 0, 0));
    let start: Date | null = null, end: Date | null = null;
    if (m && (m[3] || m[6] || m[0].includes(':') || /[-–]/.test(m[0]) || /\bto\b/i.test(m[0]))) {
      const apEnd = m[6], apStart = m[3] || apEnd;
      let sh = to24(+m[1], apStart), eh = to24(+m[4], apEnd);
      // "6-7" with no am/pm: before 7 means evening.
      if (!apStart && !apEnd && sh < 7) { sh += 12; eh += 12; }
      if (!m[3] && apEnd && sh > eh) sh = to24(+m[1], 'am'); // "11-1pm" = 11am to 1pm
      if (!apEnd && eh < sh && eh + 12 > sh && eh + 12 < 24) eh += 12; // "12-1", "2pm-4" end in the afternoon
      if (sh > 23 || eh > 23 || +(m[2] || 0) > 59 || +(m[5] || 0) > 59) sh = eh = NaN;
      start = new Date(day); start.setHours(sh, +(m[2] || 0), 0, 0);
      end = new Date(day); end.setHours(eh, +(m[5] || 0), 0, 0);
      if (end <= start) end.setDate(end.getDate() + 1);
      if (isNaN(+start)) start = end = null;
    }
    const title = cap(tidy(s.replace(RANGE_RE, '').replace(DAY_RE, '').replace(/\b(from|at)\s*$/i, '')));
    return {
      kind, table: 'blocks', ok: !!(title && start && end),
      row: { title, starts_at: start?.toISOString(), ends_at: end?.toISOString() },
      fields: [['Block', title || 'Type what it is'], ['When', start && end ? dayLabel(start, now) + ' ' + hhmm(start) + '–' + hhmm(end) : 'Add a time, like 9-11'], ['Notify', 'When it starts']]
    };
  }

  if (kind === 'Study') {
    const durs = [...s.matchAll(new RegExp(DUR_RE.source, 'gi'))]; // "2h 30m" adds up
    const minutes = durs.length ? Math.round(durs.reduce((t, m) => t + +m[1] * (/^h/i.test(m[2]) ? 60 : 1), 0)) : 25;
    const topic = cap(tidy(s.replace(new RegExp(DUR_RE.source, 'gi'), '').replace(/^(study|studied|read|revise|learn)\s+/i, ''))) || 'Study';
    const words = new Set(lower.match(/[a-z0-9+#]+/g) ?? []);
    const course = ctx.courses?.find((c) => lower.includes(c.name.toLowerCase())) ??
      ctx.courses?.find((c) => c.name.toLowerCase().split(/\s+/).some((w) => w.length > 2 && !COURSE_STOP.has(w) && words.has(w)));
    return {
      kind, table: 'study_sessions', ok: minutes > 0 && minutes <= 720,
      row: { topic, minutes, course_id: course?.id ?? null, started_at: new Date(now.getTime() - minutes * 6e4).toISOString() },
      fields: [['Topic', topic], ['Course', course?.name ?? 'None'], ['Length', minutes + ' min'], ['Height gained', minutes + ' m']]
    };
  }

  if (kind === 'Expense') {
    const m = s.match(MONEY_END) || s.match(MONEY_SYM) || s.match(MONEY_ANY);
    const amount = amountOf(m);
    const what = cap(tidy(s.replace(m?.[0] ?? '', '').replace(/[$€£₹]/g, '')));
    return {
      kind, table: 'expenses', ok: amount > 0 && amount < 1e9 && !!what,
      row: { what, amount, category: category(lower) },
      fields: [['What', what || 'Type what it was'], ['Amount', amount < 0 ? 'Refunds can’t be added here' : amount >= 1e9 ? 'That amount is too big' : amount ? amount.toFixed(2) : 'Add an amount at the end'], ['Category', category(lower)]]
    };
  }

  if (kind === 'Meal') {
    const km = lower.match(/\b(breakfast|lunch|dinner|snack)\b/);
    const h = now.getHours();
    const mealKind = km ? cap(km[1]) : h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 22 ? 'Dinner' : 'Snack';
    const kcal = lower.match(/(\d+)\s*(kcal|cals?|calories)\b/);
    const protein = lower.match(/(\d+)\s*g?\s*protein/);
    const healthy = !JUNK.test(lower);
    const note = tidy(s.replace(/\b(ate|had)\b/gi, '').replace(/\b(breakfast|lunch|dinner|snack)\b/gi, '').replace(/(\d+)\s*(kcal|cals?|calories)\b/gi, '').replace(/(\d+)\s*g?\s*protein/gi, ''));
    return {
      kind, table: 'meals', ok: true,
      row: { kind: mealKind, healthy, kcal: kcal ? +kcal[1] : null, protein: protein ? +protein[1] : null, note: note || null },
      fields: [['Meal', mealKind + (note ? ', ' + note : '')], ['Healthy or junk', healthy ? 'Healthy' : 'Junk'], ['Calories', kcal ? kcal[1] + ' kcal' : 'Not set'], ['Protein', protein ? protein[1] + ' g' : 'Not set']]
    };
  }

  if (kind === 'Water') {
    // "500ml" or "1.5 l" counts 250 ml a glass; otherwise the number of glasses.
    const vol = lower.match(/(\d+(?:\.\d+)?)\s?(ml|l|litres?|liters?)\b/);
    const raw = vol ? +vol[1] * (vol[2] === 'ml' ? 1 : 1000) / 250 : +(lower.match(/(\d+)/)?.[1] ?? 1);
    const n = Math.min(Math.max(Math.round(raw), 1), 20);
    return { kind, table: 'water', ok: true, row: { glasses: n }, fields: [['Glasses', String(n)]] };
  }

  // Saving
  const m = s.match(MONEY_SYM) || s.match(MONEY_ANY);
  const amount = amountOf(m);
  const goal = ctx.goals?.find((g) => lower.includes(g.name.toLowerCase()) || g.name.toLowerCase().split(' ').some((w) => w.length > 3 && lower.includes(w)));
  return {
    kind, table: 'savings_deposits', ok: amount > 0 && amount < 1e9,
    row: { amount, goal_id: goal?.id ?? null },
    fields: [['Amount', amount ? amount.toFixed(2) : 'Add an amount'], ['Goal', goal?.name ?? 'Monthly target only']]
  };
}

export const REPEAT_LABEL: Record<string, string> = { daily: 'Every day', weekdays: 'Weekdays', weekly: 'Every week', monthly: 'Every month' };

export function category(lower: string): string {
  if (/\b(lunch|dinner|breakfast|coffee|food|groceries|grocery|snack|cafe|restaurant|pizza|tea)\b/.test(lower)) return 'Food';
  if (/\b(uber|lyft|bus|train|metro|taxi|fuel|gas|petrol|parking|ticket)\b/.test(lower)) return 'Transport';
  if (/\b(rent|bill|phone|internet|electricity|wifi|insurance)\b/.test(lower)) return 'Bills';
  if (/\b(book|books|course|udemy|class|tuition|stationery)\b/.test(lower)) return 'Study';
  if (/\b(movie|game|netflix|spotify|concert|party|drinks)\b/.test(lower)) return 'Fun';
  return 'Other';
}
