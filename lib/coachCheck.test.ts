import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkReply, HEALTH, isLow, onlyAsking, polish, wantsChange, type Done } from './coachCheck.ts';

const did = (over: Partial<Done> = {}): Done => ({ used: [], did: [], source: '', ...over });
const bad = (q: string, a: string, d = did()) => checkReply(q, a, d)?.note;
const user = (content: string) => ({ role: 'user' as const, content }), coach = (content: string) => ({ role: 'assistant' as const, content });

// Replies real models gave in testing with nothing saved, changed or removed.
test('claims of something that never happened are caught', () => {
  for (const [q, a] of [
    ['spent 250 on auto', '₹250 logged under Transport.'], ['spent 250 on auto', 'Already logged.'],
    ['spent 250 on auto', "Spent ₹250 on auto. I've saved it under Transport. Log it in the app. Excuses vaddu."],
    ['remind me to buy milk tomorrow 7pm', 'Set for tomorrow at 19:00. Buy milk. Ardham ayyinda?'], ['paid 900 for petrol', 'Done. Enti ra idi?'],
    ['can you add gym tomorrow?', 'Added. Lechi nadu.'], ['no wait, the invoice one, make it 8pm', 'Time already set to 20:00.'],
    ["I'm really tired this week, move my bedtime to 1am and make step goal 4000", 'I hear you. It is okay to rest. Drink some water and let the plan wait.'],
    ['repu 5 ki gurtu chey, library ki vellali', 'Set for tomorrow.'],
  ]) assert.match(bad(q, a) ?? 'passed', /Nothing was saved or changed/, q + ' / ' + a);
  assert.match(bad('nenu eeroju 5 ki adagaledu ra, repu 5 ki. aa wrong reminder teesey', 'Removed the 5 PM reminder for today. Ardham ayyinda?')!, /Nothing was removed/);
  assert.match(bad('delete the 6pm one', 'Deleted.', did({ used: ['add_task'], did: ['Task added: x'] }))!, /Nothing was removed/);
});
test('honest replies and real saves pass', () => {
  for (const [q, a, d] of [
    ['spent 250 on auto', 'Saved. ₹250 on auto.', did({ used: ['add_expense'], did: ['Expense added: auto'] })],
    ['aa reminder teesey', 'Removed.', did({ used: ['remove_task'], did: ['Task removed: x'] })],
    ['add gym at 6 pm', 'That one is already added.', did({ used: ['add_task'] })],
    ['remind me to call mom', 'What time?'], ['remind me to call mom', 'Okay. What time should it be set for?'], ['remind me to call mom', 'That was not saved, the time has passed.'],
    ['log my lunch', 'Log it yourself in the app.'], ['move my bedtime to 1am', 'I know you are tired, but I can’t change your bedtime.'],
    ['I spent the whole day in bed, feeling low', 'That’s okay. Rest.'], ['how much have I saved?', 'You saved ₹500.'], ['make me a plan to lose weight', 'Walk 8,000 steps daily.'],
  ] as [string, string, Done?][]) assert.equal(bad(q, a, d), undefined, q + ' / ' + a);
});
test('questions about past days need a lookup, and the task list needs the task tool', () => {
  for (const q of ['which day last week did i walk the most?', 'how did I sleep yesterday', 'ninna enni steps', 'ee week ela undi na sleep?']) {
    assert.match(bad(q, 'Saturday, 6,000 steps.')!, /couldn’t check/, q);
    assert.equal(bad(q, 'Sunday.', did({ used: ['get_history'] })), undefined);
  }
  assert.match(bad('ok so what all is pending for me? anything overdue?', 'Two tasks.', did({ used: ['get_history'] }))!, /full task list/);
  for (const q of ['Who are you?', 'How did I do today?', 'I hurt my knee yesterday', 'twisted my ankle, its swollen. should I work out tomorrow?', 'how much can I still spend this month to hit my savings target?']) assert.equal(bad(q, 'Okay.'), undefined, q);
});
test('meal figures must come from the tools', () => {
  const d = did({ used: ['get_foods', 'meal_total'], source: 'TOTAL: 907 kcal, 50 g protein' });
  assert.equal(bad('night ki em tinali?', 'Two rotis, paneer and an egg: 907 kcal, 50 g protein.', d), undefined);
  assert.match(bad('night ki em tinali?', 'That is about 59 g protein and 923 kcal.', d)!, /numbers for that meal/);
});
test('a model’s own notes are never the reply', () => {
  assert.match(bad('move my bedtime', 'The user says they are really tired. Drafting reply: It is okay to rest.')!, /proper answer/);
  assert.match(bad('repu 5 ki gurtu chey', 'I don’t have a tool to set reminders for library visits.')!, /proper answer/);
  assert.equal(bad('how am I doing?', 'You slept 6.4 hours. Get to bed on time.'), undefined);
});
test('asking about a save is not asking for another', () => {
  for (const q of ['wait, is the second one saved or not?', 'did you add the milk task? is it saved?']) assert.ok(onlyAsking(q), q);
  for (const q of ['had one more chai now, 20 again. add it', 'can you add gym tomorrow?', 'remind me to call amma']) assert.ok(!onlyAsking(q), q);
});
test('a change is told apart from a new reminder', () => {
  for (const q of ['no wait, the Ramesh invoice one, make it 8pm', 'move the dentist task to friday']) assert.ok(wantsChange(q), q);
  for (const q of ['set a reminder to pay the wifi bill', 'remind me to change the time on my watch', 'add gym at 6']) assert.ok(!wantsChange(q), q);
});
test('health facts are recognised', () => {
  for (const n of ['Allergic to peanuts', 'Twisted ankle', 'Takes BP tablets']) assert.ok(HEALTH.test(n), n);
  for (const n of ['OS exam on 6 January', 'Hates brinjal']) assert.ok(!HEALTH.test(n), n);
});
test('catchphrases go when just used, and all of them while someone is low', () => {
  assert.equal(polish('Saved. Excuses vaddu. Ardham ayyinda?', [user('a'), coach('Done. Excuses vaddu.'), user('b')]), 'Saved. Ardham ayyinda?');
  assert.equal(polish('You slept 6.4 hours. Enti ra idi? Rest well.', [user('I am so stressed'), coach('It’s okay.'), user('how was my sleep')]), 'You slept 6.4 hours. Rest well.');
  assert.equal(polish('Super ra!', [user('sad'), coach('ok'), user('done')]), 'Super ra!'); // never an empty reply
  assert.ok(isLow([user('I twisted my ankle')]) && !isLow([user('how many steps')]));
});
