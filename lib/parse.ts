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
const DAY_RE = /\b(?:next\s+)?(today|tonight|tomorrow|tmrw|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b(?:\s+(morning|afternoon|evening|night)\b)?/i;
const PART: Record<string, number> = { morning: 9, afternoon: 15, evening: 18, night: 21 };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DOM = '(0?[1-9]|[12]\\d|3[01])';
// "28 december", "jan 5", "28/12" (day first), each with a year or without. Not "24/7", "1/4 kg", "1/3 of book" or "jan 5pm".
const DATE_RE = new RegExp(`\\b(?:on\\s+)?(?:${DOM}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}|${MON}\\s+${DOM}(?:st|nd|rd|th)?(?![:.]?\\d|\\s?(?:am|pm))|(?!24/7|1/2\\b)${DOM}/(0?[1-9]|1[0-2])(?!/(?!20[23]\\d))(?!\\d|\\s*(?:of|kg|g|cups?|tsp|tbsp|litres?|l|ml|done)\\b))(?:[/,\\s]+(20[23]\\d))?\\b`, 'i');
// Groups: 1-3 "5pm"/"5:30 pm", 4-5 "17:30", 6-7 "at 5" / "at 6 30" (no am/pm: the next one coming).
const TIME_RE = /\b(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s?(am|pm)\b|\b(?:at\s+)?(\d{1,2}):(\d{2})\b|\bat\s+(\d{1,2})(?:[\s.](\d{2}))?\b/i;
const RANGE_RE = /\b(\d{1,2})(?:[:.](\d{2}))?\s?(am|pm)?\s?(?:[-–]|to)\s?(\d{1,2})(?:[:.](\d{2}))?\s?(am|pm)?\b/i;
// "6pm to 7pm", but not "read 5 to 10 pages"
const TO_RE = /\b\d{1,2}(?:[:.]\d{2})?\s?(?:(?:am|pm)\s?to\s?\d{1,2}(?:[:.]\d{2})?(?:\s?(?:am|pm))?|to\s?\d{1,2}(?:[:.]\d{2})?\s?(?:am|pm))\b/i;
// "deep work 9 to 11" with nothing after it but a day
const TO_END = /\b\d{1,2}(?:[:.]\d{2})?\s?to\s?\d{1,2}(?:[:.]\d{2})?(?:\s+(?:today|tonight|tomorrow|tmrw|(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?))?$/i;
// "exam on 5th", and for monthly repeats also "1st" or "on 31". Other ordinals ("2nd chapter") aren't dates.
const ORDINAL = /\bon\s+(?:the\s+)?(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)\b/i;
const MONTHLY_ON = /\b(?:on\s+)?(?:the\s+)?(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)\b|\bon\s+(?:the\s+)?(0?[1-9]|[12]\d|3[01])$/i;
const DUR_RE = /\b(\d+(?:\.\d+)?)\s?(h|hr|hrs|hour|hours|m|min|mins|minutes)\b/i;
const IN_RE = /\b(?:in|after)\s+(\d+(?:\.\d+)?)\s?(h|hr|hrs|hour|hours|m|min|mins|minutes?)\b/i; // "in 30 min" is when, not how long
const apart = (t: string) => t.replace(/(\d\s?(?:h|hr|hrs|hours?))(?=\d)/gi, '$1 ') // "1h30m"
  .replace(/\b(?:rs\.?|inr)\s*(?=\d)/gi, '₹').replace(/(-?\d[\d,.]*\s?(?:k|lakhs?|lacs?)?)\s*(?:rs|rupees?|inr)\b\.?/gi, '₹$1') // "20 rs"
  .replace(/(\d[\d,.]*)\/-/g, '₹$1').replace(/\b(?:by|(wake\s+up))\s+(\d{1,2}(?:[:.]\d{2})?)(?=$|\s+(?:today|tomorrow|tmrw)$)/i, (_all, w, h) => (w ? w + ' ' : '') + 'at ' + h); // "120/-", "by 5", "wake up 5"
// An amount: "1,200" and "1,00,000" are thousands, "12,50" and "12.50" decimals, "1.2k" thousands, "-500" negative.
const AMT = '(-)?(\\d{1,3}(?:,\\d{2})*,\\d{3}|\\d+)(?:\\.(\\d+)|,(\\d{1,2}))?\\s?(k|lakhs?|lacs?)?';
const MONEY_END = new RegExp('[₹$€£]?\\s?' + AMT + '\\s*$', 'i');
const MONEY_SYM = new RegExp('[₹$€£]\\s?' + AMT, 'i');
const MONEY_ANY = new RegExp(AMT, 'i');
const amountOf = (m: RegExpMatchArray | null) =>
  !m ? 0 : (m[1] ? -1 : 1) * Math.round(+(m[2].replace(/,/g, '') + '.' + (m[3] ?? m[4] ?? '0')) * (!m[5] ? 100 : /^k/i.test(m[5]) ? 1e5 : 1e7)) / 100;
const COURSE_STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'intro', 'course', 'book', 'basics', 'guide']);
const REPEAT_RE = /\b(?:every\s?day|daily|each day|every weekday|weekdays|weekly|every week|monthly|every month|every(?=\s+(?:mon|tue|wed|thu|fri|sat|sun)))\b/i;
const JUNK = /\b(pizza|burger|fries|chips|soda|coke|cake|donut|candy|junk|kfc|mcdonald'?s?)\b/i;

export function guess(t: string): Kind {
  const s = apart(t.toLowerCase()).trim().replace(/\s+yesterday$/, '').replace(/(\d{3,}|\dk)\s+today$/, '$1'); // "movie 300 yesterday" still ends in an amount
  if (IN_RE.test(s) || /\bevery\s+\d/.test(s) || (/\d{7,}$|\d(?:[\s-]?\d){9,}$/.test(s) && !MONEY_SYM.test(s))) return 'Task'; // a long number is a phone number
  if (/\b(after|before) (breakfast|lunch|dinner)\b/.test(s)) return 'Task';
  if (/^(i\s+)?(spent|paid)\b.*\d|^(i\s+)?gave\s+₹?\d+k?\s+to\b|\d{3,}\s+paid$/.test(s)) return 'Expense';
  // "petrol 22/12 500" is money spent. "doctor 28 dec 11" and "train 28 dec 18.30" end in a time.
  const undated = s.replace(DATE_RE, ' ').replace(ORDINAL, ' '), spent = undated !== s && !TIME_RE.test(s) && !REPEAT_RE.test(s) && !/\b(1\d|2[0-3])\.[0-5]\d$/.test(s) && amountOf(undated.match(MONEY_END)) > 12;
  if ((ORDINAL.test(s) && !spent) || (/month/.test(s) && REPEAT_RE.test(s) && MONTHLY_ON.test(s))) return 'Task';
  const when = DAY_RE.test(s) || TIME_RE.test(s) || DATE_RE.test(s);
  // "dinner tonight pizza" is food; "cook dinner tonight" and "dinner with mom tonight" are plans.
  const meal = /^((today|tonight)\s+)?(breakfast|lunch|dinner|snack|meal)\b(?!(\s+(today|tonight))?\s+(with|at)\b)/.test(s) && !TIME_RE.test(s) && !DATE_RE.test(s) && !DAY_RE.test(s.replace(/\b(today|tonight)\b/g, ''));
  // Glasses drunk, not "water the plants", "water bill 500", "water tanker 800", "a glass of milk" or "drink water at 5pm".
  if (/\bwater\b|\b(\d+|an?|one|two|three|four) glass(es)?\b(?! of (?!water))|^glass(es)?$|^\d+(\.\d+)?\s?(ml|l|litres?|liters?)$/.test(s) && !REPEAT_RE.test(s) && !when && !/\bwater (bottles?|cans?|tankers?|tank|jug)\b|\bbill\b|\bplants?\b|\bgarden\b|\blawn\b|[₹$€£]|\bbuy\b|\bbought\b|\d{3,}$/.test(s)) return 'Water';
  if (/\bsaved?\b|\bsavings\b|\bput away\b|\bfund\b/.test(s) && /\d/.test(s)) return 'Saving';
  if (MONEY_SYM.test(s)) return 'Expense';
  if (/\bkcal\b|\bcal(orie)?s?\b|\bprotein\b(?!.*\d{3,}$)/.test(s) || (/\b(breakfast|lunch|dinner|snack|ate|meal)\b/.test(s) && !/\d\s*k?\s*$/.test(s) && (!when || meal || /\b(ate|had)\b/.test(s)))) return 'Meal';
  if (DUR_RE.test(s)) return /\b(slept|sleep|nap|call|called)\b/.test(s) ? 'Task' : 'Study';
  if (/\b\d{1,2}(:\d{2})?\s?(am|pm)?\s?[-–]\s?\d{1,2}(:\d{2})?\s?(am|pm)?\b/.test(s) || TO_RE.test(s) || (TO_END.test(s) && !/\b(study|read|revise|learn|chapters?|pages?)\b/.test(s))) return 'Block';
  if (when && !spent) return 'Task'; // "read chapter 5 tomorrow" is a plan, not study done now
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
  const on = text.match(DATE_RE);
  if (on) {
    const dom = +(on[1] ?? on[4] ?? on[5]), mon = on[6] ? +on[6] - 1 : MONTHS.indexOf((on[2] ?? on[3]).toLowerCase().slice(0, 3));
    if (on[7] && new Date(+on[7], mon, dom).getMonth() === mon) return new Date(+on[7], mon, dom);
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    for (let y = now.getFullYear(); y < now.getFullYear() + 9; y++) { // this year, or the next one that has it (29 Feb)
      const d = new Date(y, mon, dom);
      if (d.getMonth() === mon && d >= today) return d;
    }
  }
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
  const s = apart(text.trim());
  const lower = s.toLowerCase();

  if (kind === 'Task') {
    // "sunday 11" is an hour, like "sunday at 11"
    const s = apart(text.trim()).replace(new RegExp(DAY_RE.source + '\\s+(\\d{1,2})([:.]\\d{2})?$', 'i'), (all, _day, _part, h) => (+h && +h < 13 ? all.replace(/[\d:.]+$/, 'at $&') : all));
    const rm = s.match(REPEAT_RE)?.[0].toLowerCase().replace(/\s+/g, ' ');
    const repeat = !rm ? null : /day|daily/.test(rm) && !/weekday/.test(rm) ? 'daily' : /weekday/.test(rm) ? 'weekdays' : /month/.test(rm) ? 'monthly' : 'weekly';
    const tm = s.match(TIME_RE), soon = s.match(IN_RE), dom = s.match(repeat === 'monthly' ? MONTHLY_ON : ORDINAL);
    const part = PART[(s.match(DAY_RE)?.[2] ?? (DATE_RE.test(s) ? s.match(/\b(morning|afternoon|evening|night)\b/i)?.[0] : undefined))?.toLowerCase() ?? ''];
    let day = dayFrom(s, now);
    const wake = /\bwake\b/i.test(s); // never in the afternoon
    for (let i = 0; dom && !day && i < 3; i++) { // the next month that has that day
      const n = +(dom[1] ?? dom[2]), d = new Date(now.getFullYear(), now.getMonth() + i, n);
      if (d.getDate() === n && d.getTime() >= new Date(now).setHours(0, 0, 0, 0)) day = d;
    }
    const named = !!day && !DATE_RE.test(s) && !/\b(today|tonight|tomorrow|tmrw)\b/i.test(s); // "wednesday"
    let due = day, badTime = false;
    if (soon) due = new Date(now.getTime() + +soon[1] * (/^h/i.test(soon[2]) ? 36e5 : 6e4));
    else if (tm) {
      due = due ?? new Date(new Date(now).setHours(0, 0, 0, 0));
      let h = tm[1] ? to24(+tm[1], tm[3]) : +(tm[4] ?? tm[6]);
      if ((tm[6] || tm[4]?.length === 1) && h >= 1 && ((h < 7 && part !== 9 && !wake) || (h < 12 && (part > 12 || /tonight/i.test(s))))) h += 12; // "at 5" and "4:30" mean the afternoon, like blocks do
      const min = +(tm[2] ?? tm[5] ?? tm[7] ?? 0);
      badTime = h > 23 || min > 59 || (!!tm[3] && +tm[1] > 12);
      due.setHours(h, min, 0, 0);
      // "at 5" with no am/pm: 5pm if 5am has already gone today.
      if (!repeat && !named && !wake && !tm[3] && h < 12 && due < now && new Date(due.getTime() + 12 * 36e5) > now) due.setHours(h + 12);
      if (!day && due < now) due.setDate(due.getDate() + 1);
      if (named && due < now) due.setDate(due.getDate() + 7); // said on a Wednesday after 9: the next one
    } else if (due) {
      due.setHours(/tonight/i.test(s) ? 21 : part ?? 18, 0, 0, 0);
      if (named && part && due < now) due.setDate(due.getDate() + 7); // "wednesday morning", said on Wednesday evening
      if (due < now) due = new Date(Math.min(now.getTime() + 36e5, new Date(now).setHours(23, 59, 0, 0))); // "today" said late
    }
    if (repeat && !due) { due = new Date(now); due.setHours(18, 0, 0, 0); } // a repeat needs a first date
    // A repeat's first date is the next one coming, on a weekday for "weekdays".
    for (let i = 0; repeat && due && i < 400 && (due < now || (repeat === 'weekdays' && [0, 6].includes(due.getDay()))); i++) {
      if (repeat === 'monthly') due.setMonth(due.getMonth() + 1);
      else due.setDate(due.getDate() + (repeat === 'weekly' ? 7 : 1));
    }
    const title = cap(tidy(s.replace(REPEAT_RE, '').replace(IN_RE, '').replace(DATE_RE, '').replace(TIME_RE, '').replace(DAY_RE, '').replace(dom?.[0] ?? '', '').replace(DATE_RE.test(s) ? /\b(morning|afternoon|evening|night)\s*$/i : '', '').replace(/\b(by|on|due)\s*$/i, '')));
    const remind = due ? new Date(due.getTime() - (soon ? 0 : 36e5)) : null; // "in 30 min" rings then; the rest an hour before
    return {
      kind, table: 'tasks', ok: !!title && !badTime,
      row: { title, due_at: due?.toISOString() ?? null, remind_at: remind && remind > now ? remind.toISOString() : null, repeat },
      fields: [['Task', title || 'Type what to do'], ['Due', badTime ? 'Check the time' : due ? dayLabel(due, now) + ' ' + hhmm(due) : 'No date'], ['Remind me', remind && remind > now ? (soon ? 'When it’s due' : '1 hour before') : 'No reminder'], ...(repeat ? [['Repeats', REPEAT_LABEL[repeat]] as [string, string]] : [])]
    };
  }

  if (kind === 'Block') {
    const m = s.match(RANGE_RE);
    const day = dayFrom(s, now) ?? new Date(new Date(ctx.day ?? now).setHours(0, 0, 0, 0));
    let start: Date | null = null, end: Date | null = null;
    if (m && (m[3] || m[6] || m[0].includes(':') || /[-–]/.test(m[0]) || /\bto\b/i.test(m[0]))) {
      const apEnd = m[6], apStart = m[3] || apEnd;
      let sh = to24(+m[1], apStart), eh = to24(+m[4], apEnd);
      const sm = +(m[2] || 0), em = +(m[5] || 0), ends = () => eh * 60 + em, starts = () => sh * 60 + sm;
      // "6-7" with no am/pm: before 7 means evening.
      if (!apStart && !apEnd && sh < 7 && !/\bmorning\b/i.test(s)) { sh += 12; eh += 12; }
      if (!m[3] && apEnd && sh > eh) sh = to24(+m[1], 'am'); // "11-1pm" = 11am to 1pm
      if (!apEnd && ends() <= starts() && ends() + 720 > starts() && eh + 12 < 24) eh += 12; // "12-1", "2pm-4", "9-9" end later in the day
      if (sh > 23 || eh > 23 || sm > 59 || em > 59 || ends() === starts()) sh = eh = NaN;
      start = new Date(day); start.setHours(sh, sm, 0, 0);
      end = new Date(day); end.setHours(eh, em, 0, 0);
      if (end <= start) end.setDate(end.getDate() + 1);
      if (isNaN(+start)) start = end = null;
    }
    const title = cap(tidy(s.replace(DATE_RE, '').replace(RANGE_RE, '').replace(DAY_RE, '').replace(/\b(from|at)\s*$/i, '')));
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
    const plain = s.replace(/\s+(yesterday|today)\s*$/i, ''), m = plain.match(MONEY_END) || s.match(MONEY_SYM) || s.match(MONEY_ANY);
    const amount = amountOf(m);
    const back = /\byesterday\b/i.test(s), on = new Date(now.getTime()); on.setDate(on.getDate() - 1);
    const what = cap(tidy(s.replace(m?.[0] ?? '', '').replace(/[$€£₹]/g, '').replace(/\b(yesterday|today)\b/gi, '').replace(/^\s*(i\s+)?(spent|paid|gave)\s+((on|to|for)\s+)?/i, '')));
    return {
      kind, table: 'expenses', ok: amount > 0 && amount < 1e9 && !!what,
      row: { what, amount, category: category(lower), ...(back && { spent_at: on.toISOString() }) },
      fields: [['What', what || 'Type what it was'], ['Amount', amount < 0 ? 'Refunds can’t be added here' : amount >= 1e9 ? 'That amount is too big' : amount ? amount.toFixed(2) : 'Add an amount at the end'], ['Category', category(lower)], ...(back ? [['When', 'Yesterday'] as [string, string]] : [])]
    };
  }

  if (kind === 'Meal') {
    const km = lower.match(/\b(breakfast|lunch|dinner|snack)\b/);
    const h = now.getHours();
    const mealKind = km ? cap(km[1]) : h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 22 ? 'Dinner' : 'Snack';
    const kcal = lower.match(/((?:^|\s)-)?(\d+(?:\.\d+)?)\s*(kcal|cals?|calories)\b/), minus = !!kcal?.[1];
    const protein = lower.match(/(\d+(?:\.\d+)?)\s*g?\s*protein/);
    const healthy = !JUNK.test(lower);
    const note = tidy(s.replace(/\b(ate|had)\b/gi, '').replace(/\b(breakfast|lunch|dinner|snack)\b/gi, '').replace(/(\d+(?:\.\d+)?)\s*(kcal|cals?|calories)\b/gi, '').replace(/(\d+(?:\.\d+)?)\s*g?\s*protein/gi, ''));
    return {
      kind, table: 'meals', ok: !minus,
      row: { kind: mealKind, healthy, kcal: kcal ? Math.round(+kcal[2]) : null, protein: protein ? Math.round(+protein[1]) : null, note: note || null },
      fields: [['Meal', mealKind + (note ? ', ' + note : '')], ['Healthy or junk', healthy ? 'Healthy' : 'Junk'], ['Calories', minus ? 'Can’t be below zero' : kcal ? Math.round(+kcal[2]) + ' kcal' : 'Not set'], ['Protein', protein ? Math.round(+protein[1]) + ' g' : 'Not set']]
    };
  }

  if (kind === 'Water') {
    // "500ml" or "1.5 l" counts 250 ml a glass; otherwise the number of glasses.
    const vol = lower.match(/(\d+(?:\.\d+)?)\s?(ml|l|litres?|liters?)\b/);
    const raw = vol ? +vol[1] * (vol[2] === 'ml' ? 1 : 1000) / 250 : +(lower.match(/(?:^|\s)-?\d+/)?.[0] ?? { two: 2, three: 3, four: 4 }[lower.match(/\b(two|three|four)\b/)?.[0] ?? ''] ?? 1);
    const n = Math.min(Math.max(Math.round(raw), 1), 20);
    return { kind, table: 'water', ok: raw > 0, row: { glasses: n }, fields: [['Glasses', raw > 0 ? String(n) : 'Add at least one']] };
  }

  // Saving
  // "save for iphone 15 2000" and "save 500 for iphone 15": the amount is the bigger number, unless one has a currency sign.
  const sym = s.match(MONEY_SYM), nums = [...s.matchAll(new RegExp(AMT, 'gi'))].map(amountOf), sums = nums.filter((n) => !(n > 2019 && n < 2040)), all = sums.length ? sums : nums; // "trip 2027" is a year
  const amount = sym ? amountOf(sym) : all.length ? Math.max(...all) : 0;
  const goal = ctx.goals?.find((g) => lower.includes(g.name.toLowerCase()) || g.name.toLowerCase().split(' ').some((w) => w.length > 3 && lower.includes(w)));
  return {
    kind, table: 'savings_deposits', ok: amount > 0 && amount < 1e9,
    row: { amount, goal_id: goal?.id ?? null },
    fields: [['Amount', amount ? amount.toFixed(2) : 'Add an amount'], ['Goal', goal?.name ?? 'Monthly target only']]
  };
}

/** A typed link as a full address, or null when it isn't one ("hello world", "notalink"). */
export function webLink(text: string): string | null {
  const t = text.trim(), url = /^https?:\/\//i.test(t) ? t : 'https://' + t;
  const plain = t === url || (/^[^\s/@:]+\.\p{L}{2,}(?=[/:?#]|$)/iu.test(t) && !/^[^/]+\.(pdf|docx?|pptx?|xlsx?|txt|png|jpe?g)$/i.test(t)); // not "12.30", an email or "chapter3.pdf"
  try { return plain && !/\s/.test(t) && /[^.]\.[^.]|^localhost$|^\[/.test(new URL(url).hostname) ? url : null; } catch { return null; }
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
