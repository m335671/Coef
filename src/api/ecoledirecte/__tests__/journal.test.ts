import { masquer, noter, viderJournal } from '../journal';

test('journal : chemin sans paramètres ni identifiants, limité, vidé à la lecture', () => {
  expect(masquer('/eleves/123456/messages/9876.awp?mode=destinataire')).toBe('/eleves/#/messages/#.awp');
  viderJournal();
  const t = new Date(2026, 11, 11, 15, 16, 2);
  noter('/eleves/123456/notes.awp?verbe=get', 'HTTP 500', t.getTime() - 412, t);
  for (let i = 0; i < 40; i++) noter('/login.awp', 'code 200', t.getTime(), t);
  const j = viderJournal();
  expect(j).toHaveLength(30);
  expect(j.at(-1)).toBe('15:16:02 /login.awp → code 200 (0 ms)');
  noter('/eleves/123456/notes.awp?verbe=get', 'HTTP 500', t.getTime() - 412, t);
  expect(viderJournal()).toEqual(['15:16:02 /eleves/#/notes.awp → HTTP 500 (412 ms)']);
  expect(viderJournal()).toEqual([]);
});
