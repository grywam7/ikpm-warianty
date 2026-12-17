// Ekran Start: co pilne i co zrobić dalej. Każdy wiersz ma jedno zdanie o stanie, jedną datę albo kwotę i przycisk z czynnością.
import { realizations, quotes, realJobs, progress, dueInfo, nextStep, builderLink, realizationOf, totals, link, dateText, pln, jobsText, plural, todayISO, isoDay } from './app.js';

const MISSING = { klient: 'Brakuje klienta', pokoje: 'Brakuje pokoi', prace: 'Brakuje prac', wykonawcy: 'Brakuje wykonawców', termin: 'Brakuje terminu zakończenia', sprawdz: 'Gotowa do sprawdzenia' };

const realizationRow = (r) => {
  const _p = progress(r); const _due = dueInfo(r); const _show = link(`screens/realization-show.html?id=${r.id}`);
  const _remake = realJobs(r).filter((j) => j.status === 'remake').length;
  const _finished = _p.all > 0 && _p.done === _p.all;
  const _cta = r.status === 'planned' ? { label: 'Rozpocznij', href: `${_show}&akcja=rozpocznij` }
    : _finished ? { label: 'Zakończ', href: `${_show}&akcja=zakoncz` } : { label: 'Oznacz postęp', href: link(`screens/obchod.html?id=${r.id}&krok=pokoj`) };
  return {
    key: `r${r.id}`, type: 'Realizacja', icon: 'cone-striped', title: r.client.name, place: r.site_address, href: _show, days: _due.days ?? 9999, late: _due.late,
    state: r.status === 'planned' ? `Planowana, ${jobsText(_p.all)}` : `Zrobione ${_p.done} z ${_p.all} prac`, pct: r.status === 'planned' ? null : _p.pct,
    note: _remake ? `Do poprawy: ${jobsText(_remake)}` : '', end: _due.text, endMeta: _due.date ? dateText(_due.date) : '', cta: _cta, planned: r.status === 'planned',
  };
};

const quoteRow = (q) => {
  const _show = link(`screens/quote-show.html?id=${q.id}`);
  const _next = nextStep(q);
  const _room = q.rooms.find((r) => r.client_comment);
  const _comment = _room ? `${_room.name}: ${_room.client_comment}` : q.client_general_comment;
  const _ago = q.sent_at ? Math.round((Date.parse(todayISO()) - Date.parse(isoDay(new Date(q.sent_at)))) / 86400000) : 0;
  const _by = {
    changes_requested: { state: `„${_comment ?? ''}”`, cta: { label: 'Popraw wycenę', href: `${_show}&akcja=popraw` }, quoted: true },
    accepted: { state: 'Klient przyjął ofertę', cta: { label: 'Utwórz realizację', href: `${_show}&akcja=utworz` } },
    draft: { state: MISSING[_next.step], cta: { label: _next.label, href: builderLink(q, _next.step) } },
    sent: { state: _ago === 0 ? 'Wysłana dzisiaj' : `Wysłana ${_ago} ${plural(_ago, 'dzień', 'dni', 'dni')} temu`, cta: { label: 'Zobacz ofertę', href: _show } },
  }[q.status];
  return {
    key: `q${q.id}`, type: 'Wycena', icon: 'file-earmark-text', title: q.client?.name || 'Bez klienta', number: `#${q.id}`, place: q.site_address || '', href: _show,
    end: pln(totals(q).net), endMeta: 'netto', ..._by,
  };
};

export const startRows = () => {
  const _real = realizations().filter((r) => ['in_progress', 'planned'].includes(r.status)).map(realizationRow)
    .sort((a, b) => a.planned - b.planned || a.days - b.days);
  const _quotes = quotes();
  const _of = (status) => _quotes.filter((q) => q.status === status);
  return {
    late: _real.filter((r) => r.late),
    onTime: _real.filter((r) => !r.late),
    realizations: _real,
    comments: _of('changes_requested').map(quoteRow),
    accepted: _of('accepted').filter((q) => !realizationOf(q)).map(quoteRow),
    drafts: _of('draft').map(quoteRow),
    sent: _of('sent').map(quoteRow),
  };
};
