// Edytor wyceny. Części (klient, pokoje, wymiary, prace, wykonawcy, termin, sprawdz, wyslij) są wspólne; krok to jedna albo
// kilka części: „Kroki” mają 8 małych kroków, „Przewodnik” 4 większe. Widok „Wszystko naraz” pokazuje wszystkie części
// na jednej stronie, a kroki są w nim spisem treści. Jeden komponent dla quotes-new, builder i match-contractors.
import {
  ikpm, kit, link, go, getQuote, saveQuote, newQuote, blankRoom, applyTemplate, recalcRoom, templates, clients,
  saveClient, allJobs, newQuoteJob, byStage, totals, roomTotal, quoteCost, marginPercent, vatLabel, quoteJobs,
  hasClientComments, planSource, applyPlan, sendProblems, sendQuote, changedAfterMatching, addWorkDays, roomErrors,
  isIrregular, roomSize, roomSizeParts, DIMENSIONS, OVERRIDES, fieldNumber, jobsText, workDaysText, hoursText, pln,
  dec, dateText, clone, clientByName, saveRoomAsTemplate,
} from './app.js';
import { VARIANT } from './variant.js';

const { lineTotal, areaFor, roundHalfUp, laborUnitCost } = ikpm;

const SMALL_STEPS = [
  { key: 'klient', label: 'Klient', question: 'Dla kogo jest wycena?' },
  { key: 'pokoje', label: 'Pokoje', question: 'Jakie pokoje obejmuje wycena?' },
  { key: 'wymiary', label: 'Wymiary', question: 'Wymiary pokoju' },
  { key: 'prace', label: 'Prace', question: 'Prace w pokoju' },
  { key: 'wykonawcy', label: 'Wykonawcy', question: 'Który plan doboru wykonawców?' },
  { key: 'termin', label: 'Termin', question: 'Termin i adres inwestycji' },
  { key: 'sprawdz', label: 'Sprawdź', question: 'Sprawdź wycenę' },
  { key: 'wyslij', label: 'Wyślij', question: 'Wysłać wycenę do klienta?' },
].map((s) => ({ ...s, parts: [s.key] }));
const BIG_STEPS = [
  { key: 'klient', label: 'Klient', question: 'Dla kogo jest wycena?', parts: ['klient'] },
  { key: 'pokoje', label: 'Pokoje i prace', question: 'Pokoje i prace', parts: ['pokoje', 'wymiary', 'prace'] },
  { key: 'wykonawcy', label: 'Wykonawcy i termin', question: 'Wykonawcy i termin', parts: ['wykonawcy', 'termin'] },
  { key: 'sprawdz', label: 'Sprawdź i wyślij', question: 'Sprawdź i wyślij', parts: ['sprawdz', 'wyslij'] },
];
// „Wszystko naraz”: pasek nad treścią to spis części strony.
const PAGE_PARTS = [['klient', 'Klient'], ['pokoje', 'Pokoje i prace'], ['wykonawcy', 'Wykonawcy'], ['termin', 'Termin'], ['sprawdz', 'Sprawdź i wyślij']].map(([key, label]) => ({ key, label }));
export const STEPS = VARIANT.bigSteps ? BIG_STEPS : SMALL_STEPS;
const stepOf = (part) => STEPS.find((s) => s.parts.includes(part)) ?? STEPS[0];
const VIEW_KEY = `ikpm-${VARIANT.key}-v1-widok`;
const ASIDE_KEY = `ikpm-${VARIANT.key}-v1-podsumowanie`;
const remembered = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const remember = (key, value) => { try { localStorage.setItem(key, value); } catch { /* prywatne okno */ } };
const DIM_LABELS = kit.labels.dimension;
const OVERRIDE_LABELS = { floor_area_override: 'Podłoga (m²)', ceiling_area_override: 'Sufit (m²)', wall_area_override: 'Ściany (m²)', perimeter_override: 'Obwód (mb)' };
const PROFILE_ICONS = { cheapest: 'piggy-bank', best_quality: 'award', fastest: 'lightning-charge', fewest_crews: 'people' };

export const wizard = () => ({
  STEPS, DIMENSIONS, OVERRIDES, DIM_LABELS, OVERRIDE_LABELS, PROFILE_ICONS,
  q: null, step: 'klient', roomId: null, fromCheck: false, isNew: false, showSteps: false, savedView: remembered(VIEW_KEY) || 'steps', asideOpen: remembered(ASIDE_KEY) !== 'closed', addRoomOpen: false,
  allClients: clients(), clientSearch: '', laterPicked: false, newClientOpen: false, newClient: { name: '', email: '', phone: '', notes: '' }, newClientError: '',
  stepError: '', savedAt: '', term: { start: '', end: '', address: '' }, termDirty: false,

  init() {
    const _p = new URLSearchParams(location.search);
    const _id = _p.get('id');
    if (_id) {
      const _q = getQuote(_id);
      if (!_q || _q.deleted) { location.replace(link('screens/error-404.html')); return; }
      if (_q.status !== 'draft') { go(`screens/quote-show.html?id=${_q.id}`, 'Ta wycena jest u klienta. Kliknij „Popraw wycenę”, żeby ją zmienić.', 'alert'); return; }
      for (const room of _q.rooms) room._irregular = isIrregular(room);
      this.q = _q;
      this.step = stepOf(_p.get('krok') || document.body.dataset.step || 'sprawdz').key;
    } else {
      this.isNew = true;
      this.q = { id: null, status: 'draft', client: null, rooms: [], markup_percent: '20.0', vat_rate: '8.0', notes: null };
      this.step = 'klient';
    }
    this.roomId = Number(_p.get('pokoj')) || this.q.rooms[0]?.id || null;
    this.loadTerm();
    const _part = _p.get('krok');
    this.syncUrl();
    if (_part && (this.all || !stepOf(_part).parts.slice(0, _part === 'prace' ? 3 : 1).includes(_part))) this.$nextTick(() => setTimeout(() => this.toPart(_part), 60));
    window.addEventListener('popstate', () => this.fromUrl());
  },
  // Wstecz przeglądarki / gest systemu: o jeden krok wstecz (każda zmiana kroku to wpis w historii).
  fromUrl() {
    const _p = new URLSearchParams(location.search);
    if (!this.q.id || _p.get('id') !== String(this.q.id)) { location.reload(); return; }
    this.step = stepOf(_p.get('krok') || 'sprawdz').key;
    this.roomId = Number(_p.get('pokoj')) || this.q.rooms[0]?.id || null;
    this.fromCheck = false; this.showSteps = false; this.stepError = '';
    this.loadTerm();
    this.syncUrl();
    this.$nextTick(() => { if (this.all) { this.toPart(_p.get('krok')); return; } window.scrollTo(0, 0); document.getElementById('wz-h1')?.focus(); });
  },

  // ---------------------------------------------------------- nawigacja kroków
  get navSteps() { return this.all ? PAGE_PARTS : STEPS; },
  get all() { return this.savedView === 'all' && !this.isNew; },
  setView(view) {
    this.savedView = view; remember(VIEW_KEY, view); this.stepError = ''; this.fromCheck = false;
    this.$nextTick(() => { if (view === 'all') this.toPart(this.step); else { window.scrollTo(0, 0); document.getElementById('wz-h1')?.focus(); } });
  },
  toggleAside() { this.asideOpen = !this.asideOpen; remember(ASIDE_KEY, this.asideOpen ? 'open' : 'closed'); },
  shows(part) { return this.all || STEPS[this.stepIndex].parts.includes(part); },
  // Pokój z wymiarami i pracami na jednej stronie (Przewodnik, „Wszystko naraz”); w małych krokach to osobne strony.
  get roomEditor() { return this.all || VARIANT.bigSteps; },
  get manyParts() { return this.all || STEPS[this.stepIndex].parts.length > 1; },
  // W widoku „Wszystko naraz” wymiary i prace są przy każdym pokoju — przewijamy do bieżącego.
  toPart(part) {
    const _id = this.all && this.room ? { wymiary: `room-${this.room.id}`, prace: `jobs-${this.room.id}` }[part] : null;
    const _el = document.getElementById(_id ?? `part-${part}`);
    if (!_el) return;
    _el.tabIndex = -1; _el.focus({ preventScroll: true });
    _el.scrollIntoView({ block: 'start', behavior: 'instant' });
  },
  get stepIndex() { return STEPS.findIndex((s) => s.key === this.step); },
  get stepLabel() { return STEPS[this.stepIndex].label; },
  get room() { return this.q?.rooms.find((r) => r.id === this.roomId) ?? this.q?.rooms[0] ?? null; },
  get roomList() { if (this.all) return this.q.rooms; return this.room ? [this.room] : []; },
  roomNo(room) { return this.q.rooms.indexOf(room) + 1; },
  get roomIndex() { return this.q.rooms.indexOf(this.room); },
  get perRoom() { return STEPS[this.stepIndex].parts.some((p) => ['wymiary', 'prace'].includes(p)); },
  get question() {
    if (this.all) return 'Cała wycena';
    if (this.step === 'wymiary' && this.room) return `Wymiary: ${this.room.name}`;
    if (this.step === 'prace' && this.room) return `Prace: ${this.room.name}`;
    if (this.step === 'wyslij' && this.q.client?.email) return `Wysłać wycenę do ${this.q.client.email}?`;
    return STEPS[this.stepIndex].question;
  },
  get heading() { return this.q.id ? `Wycena #${this.q.id}${this.q.client ? ` · ${this.q.client.name}` : ''}` : 'Nowa wycena'; },
  // Krok „gotowy” dopiero, gdy każdy pokój go ma (pokój bez wymiarów albo bez prac nie jest skończony).
  stepDone(key) { return stepOf(key).parts.filter((p) => p !== 'wyslij' || key === 'wyslij').every((p) => this.partDone(p)); },
  partDone(key) {
    const _q = this.q; const _jobs = quoteJobs(_q);
    return {
      klient: Boolean(_q.client),
      pokoje: _q.rooms.length > 0,
      wymiary: _q.rooms.length > 0 && (this.isWholeObject || _q.rooms.every((r) => roomSize(r) && roomErrors(r).length === 0)),
      prace: _q.rooms.length > 0 && _q.rooms.every((r) => r.jobs.length > 0),
      wykonawcy: _jobs.length > 0 && _jobs.every((j) => j.contractor) && changedAfterMatching(_q).length === 0,
      termin: Boolean(_q.planned_end_on),
      sprawdz: _q.id && sendProblems(_q).length === 0,
      wyslij: _q.status === 'sent',
    }[key];
  },
  stepWarn(key) { return key === 'wykonawcy' && changedAfterMatching(this.q).length > 0; },
  stepClass(key) {
    const _warn = this.step !== key && this.stepWarn(key);
    return { 'is-warn': Boolean(_warn), 'is-done': !_warn && this.step !== key && Boolean(this.stepDone(key)) };
  },
  stepStateText(key) {
    if (this.stepWarn(key)) return '(ilość zmieniona po doborze)';
    return this.stepDone(key) ? '(gotowe)' : '';
  },
  syncUrl(push = false) {
    if (!this.q.id) return;
    const _file = this.step === 'wykonawcy' ? 'match-contractors' : 'builder';
    const _room = this.perRoom && this.room ? `&pokoj=${this.room.id}` : '';
    const _url = link(`screens/${_file}.html?id=${this.q.id}&krok=${this.step}${_room}`);
    if (push && _url !== location.href) history.pushState(null, '', _url); else history.replaceState(null, '', _url);
    document.title = `${this.stepLabel} — Wycena #${this.q.id} — IKPM`;
  },
  // `key` — krok albo część (np. „Popraw” przy brakującym terminie); w większym kroku przewija do tej części.
  go(key, { fromCheck = false, replace = false } = {}) {
    if (key === 'wymiary' && this.isWholeObject) key = 'prace'; // „Cały obiekt” nie ma wymiarów
    const _step = stepOf(key).key;
    if (this.isNew && _step !== 'klient') { this.stepError = 'Najpierw wybierz klienta albo „Wybierz później” i przejdź dalej.'; return; }
    const _leavesTerm = this.step === stepOf('termin').key && _step !== this.step;
    if (_leavesTerm && !this.termOk()) return;
    const _same = _step === this.step;
    this.stepError = '';
    this.fromCheck = fromCheck && !this.all;
    this.step = _step;
    this.showSteps = false;
    if (this.perRoom && !this.room) this.roomId = this.q.rooms[0]?.id ?? null;
    if (_step === stepOf('termin').key && !_same && !this.termDirty) this.loadTerm();
    this.syncUrl(!replace);
    this.$nextTick(() => {
      if (this.all) { this.toPart(key); return; }
      if (key !== _step) { this.toPart(key); return; }
      window.scrollTo(0, 0); document.getElementById('wz-h1')?.focus({ preventScroll: true });
    });
  },
  change(key) { this.go(key, { fromCheck: true }); },
  fix(problem) { if (problem.roomId) this.roomId = problem.roomId; this.change(problem.step); },
  selectRoom(id) {
    this.roomId = id; this.addRoomOpen = false;
    if (this.all) { this.$nextTick(() => document.getElementById(`room-${id}`)?.scrollIntoView({ block: 'start', behavior: 'instant' })); return; }
    this.syncUrl(); this.$nextTick(() => { window.scrollTo(0, 0); document.getElementById('wz-h1')?.focus({ preventScroll: true }); });
  },
  get isLast() { return this.all || this.stepIndex === STEPS.length - 1; },
  // Główny przycisk mówi, co naprawdę zrobi: przy brakach prowadzi do pierwszego z nich, nigdy nie wysyła.
  get blocked() { return (this.isLast || this.step === 'sprawdz') && this.problems.length > 0; },
  get termNext() { return !this.all && this.manyParts && this.shows('termin') && this.partDone('wykonawcy') && !this.q.planned_end_on; },
  get nextLabel() {
    if (this.fromCheck) return 'Wróć do „Sprawdź”';
    if (this.blocked) return this.problems[0].fix;
    if (this.isLast) return 'Wyślij do klienta';
    if (this.termNext) return 'Ustaw termin';
    if (this.perRoom && this.roomIndex < this.q.rooms.length - 1) return `Następny pokój: ${this.q.rooms[this.roomIndex + 1].name}`;
    return `Dalej: ${this.step === 'pokoje' && this.isWholeObject && !VARIANT.bigSteps ? 'Prace' : STEPS[this.stepIndex + 1].label}`;
  },
  // Pytanie kroku „Wykonawcy” to wybór planu — „Dalej” nie jest główną akcją, dopóki plan nie jest zastosowany.
  get nextPrimary() { return !(this.step === 'wykonawcy' && this.plans && !this.partDone('wykonawcy')); },
  next() {
    this.stepError = '';
    if (this.blocked && !this.fromCheck) return this.fix(this.problems[0]);
    if (this.isLast && !this.fromCheck) return this.send();
    if (this.step === 'klient' && this.isNew) return this.createQuote();
    if (this.step === 'pokoje' && this.q.rooms.length === 0) { this.stepError = 'Dodaj co najmniej jeden pokój — z szablonu albo nowy.'; return; }
    if (this.shows('wymiary') && this.room && roomErrors(this.room).length) { this.stepError = roomErrors(this.room)[0]; return; }
    if (this.shows('termin') && !this.termOk()) return;
    if (this.fromCheck) return this.go('sprawdz');
    if (this.termNext) { this.toPart('termin'); document.getElementById('end-on')?.focus({ preventScroll: true }); return; }
    if (this.perRoom && this.roomIndex < this.q.rooms.length - 1) return this.selectRoom(this.q.rooms[this.roomIndex + 1].id);
    const _next = STEPS[this.stepIndex + 1].key;
    if (['wymiary', 'prace', ...(VARIANT.bigSteps ? ['pokoje'] : [])].includes(_next)) this.roomId = this.q.rooms[0]?.id ?? null;
    if (_next === 'wymiary' && this.isWholeObject) return this.go('prace');
    this.go(_next);
  },
  back() {
    if (this.perRoom && this.roomIndex > 0) return this.selectRoom(this.q.rooms[this.roomIndex - 1].id);
    if (this.stepIndex === 0) { location.href = link('index.html'); return; }
    const _prev = STEPS[this.stepIndex - 1].key;
    if (['wymiary', 'prace', ...(VARIANT.bigSteps ? ['pokoje'] : [])].includes(_prev)) this.roomId = this.q.rooms.at(-1)?.id ?? null;
    if (_prev === 'wymiary' && this.isWholeObject) return this.go('pokoje');
    this.go(_prev);
  },
  get isWholeObject() { return this.q.rooms.length === 1 && this.q.rooms[0].name === 'Cały obiekt' && !roomSize(this.q.rooms[0]); },
  save() {
    if (!this.q.id) return;
    saveQuote(this.q);
    this.savedAt = new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  },

  // ---------------------------------------------------------- krok 1: klient
  get clientRecord() { return this.q.client ? clientByName(this.q.client.name) : null; },
  get clientList() {
    const _s = this.clientSearch.trim().toLowerCase();
    return this.allClients.filter((c) => !_s || c.name.toLowerCase().includes(_s) || (c.email ?? '').toLowerCase().includes(_s));
  },
  pickClientId(id) { const _c = clients().find((c) => String(c.id) === String(id)); this.pickClient(_c ?? null); },
  pickClient(c) {
    this.laterPicked = c === null;
    this.q.client = c ? { name: c.name, email: c.email, phone: c.phone } : null;
    this.save();
  },
  addClient() {
    if (!this.newClient.name.trim()) { this.newClientError = 'Nazwa nie może być pusta'; return; }
    if (this.newClient.email && !/^[^@\s]+@[^@\s]+$/.test(this.newClient.email)) { this.newClientError = 'Email jest nieprawidłowy'; return; }
    const _c = saveClient({ ...this.newClient, name: this.newClient.name.trim() });
    this.q.client = { name: _c.name, email: _c.email || null, phone: _c.phone || null };
    this.allClients = clients(); this.clientSearch = '';
    this.newClientOpen = false; this.newClientError = '';
    this.newClient = { name: '', email: '', phone: '', notes: '' };
    this.save();
    this.$store.toast.show(this.q.id ? 'Klient utworzony i przypisany do wyceny.' : 'Klient utworzony.');
  },
  createQuote() {
    const _q = newQuote(this.q.client);
    this.q = _q; this.isNew = false;
    this.roomId = _q.rooms[0]?.id ?? null;
    this.$store.toast.show(`Wycena #${_q.id} utworzona. Dodaj pokoje.`);
    this.addRoomOpen = true;
    this.go('pokoje', { replace: true });
  },

  // ---------------------------------------------------------- krok 2: pokoje
  templates: templates(),
  templateInfo(t) {
    const _dims = [t.length, t.width, t.height].every((v) => Number(v) > 0) ? ` · ${roomSize(t)}` : '';
    return `${t.description ? `${t.description} · ` : ''}${jobsText(t.jobs.length)}${_dims}`;
  },
  uniqueName(name) {
    let _name = name; let _n = 2;
    while (this.q.rooms.some((r) => r.name === _name)) { _name = `${name} ${_n}`; _n += 1; }
    return _name;
  },
  addRoomFromTemplate(t) {
    const _room = blankRoom(this.q, this.uniqueName(t.name), { height: null });
    applyTemplate(_room, t);
    _room._irregular = false;
    this.q.rooms.push(_room);
    this.save();
    this.roomAdded(_room);
  },
  addEmptyRoom() {
    const _room = blankRoom(this.q);
    _room._irregular = false;
    this.q.rooms.push(_room);
    this.save();
    this.roomAdded(_room);
  },
  addWholeObject() {
    this.q.rooms.push({ ...blankRoom(this.q, 'Cały obiekt', { length: '0', width: '0', height: '0' }), _irregular: false });
    this.save();
    this.roomAdded(this.q.rooms.at(-1));
  },
  roomAdded(room) {
    this.$store.toast.show(`Dodano pokój „${room.name}”.`);
    if (this.roomEditor) this.selectRoom(room.id);
  },
  renameRoom(room, el) { if (el.value.trim()) { room.name = el.value.trim().slice(0, 100); this.save(); } else el.value = room.name; },
  // Pole idzie za danymi (przeliczenie, plan, szablon), ale nie nadpisuje tego, w którym się pisze.
  fill(el, value) { if (document.activeElement !== el) el.value = value ?? ''; },
  roomInfo(room) { return [roomSize(room), jobsText(room.jobs.length)].filter(Boolean).join(' · '); },
  saveRoomTemplate(room, name) {
    const _r = saveRoomAsTemplate(room, name);
    if (_r.error) { this.$store.alert.msg = _r.error; window.scrollTo(0, 0); return; }
    this.templates = templates();
    this.$store.toast.show(_r.notice);
  },
  removeRoom(room) {
    this.$store.confirm.ask({
      title: 'Czy na pewno usunąć ten pokój i wszystkie jego prace?',
      lines: [`Pokój „${room.name}” i ${jobsText(room.jobs.length)} znikną z wyceny.`],
      ok: 'Usuń pokój', variant: 'danger',
      run: () => {
        this.q.rooms = this.q.rooms.filter((r) => r.id !== room.id);
        if (this.roomId === room.id) this.roomId = this.q.rooms[0]?.id ?? null;
        this.save();
        this.$store.toast.show('Pokój usunięty.');
      },
    });
  },

  // ---------------------------------------------------------- krok 3: wymiary
  setDim(room, field, el) {
    const _v = fieldNumber(el);
    if (_v === undefined) return;
    room[field] = _v === null ? null : String(_v);
    recalcRoom(room);
    this.save();
  },
  setIrregular(room, on) {
    room._irregular = on;
    if (!on) { for (const f of OVERRIDES) room[f] = null; recalcRoom(room); }
    this.save();
  },
  computedArea(room, field) {
    const _plain = { ...room };
    for (const f of OVERRIDES) _plain[f] = null;
    const _type = { floor_area_override: 'floor', ceiling_area_override: 'ceiling', wall_area_override: 'wall', perimeter_override: 'perimeter' }[field];
    return dec(roundHalfUp(areaFor(_plain, _type)));
  },
  areaPreview(room) {
    return [`Podłoga: ${dec(roundHalfUp(areaFor(room, 'floor')))} m²`, `Sufit: ${dec(roundHalfUp(areaFor(room, 'ceiling')))} m²`,
      `Ściany: ${dec(roundHalfUp(areaFor(room, 'wall')))} m²`, `Obwód: ${dec(roundHalfUp(areaFor(room, 'perimeter')))} mb`];
  },
  roomErrors,

  // ---------------------------------------------------------- krok 4: prace
  roomGroups(room) { return byStage(room.jobs); },
  line(job) { return lineTotal(job, this.q.markup_percent); },
  roomSum(room) { return roomTotal(this.q, room); },
  isAuto(job) { return job.area_type !== 'manual'; },
  changedJob(job) { return job.matched_quantity !== null && job.matched_quantity !== undefined && Number(job.matched_quantity) !== Number(job.quantity); },
  setQty(job, el) {
    const _v = fieldNumber(el);
    if (_v === undefined) return;
    job.quantity = _v === null ? null : roundHalfUp(_v);
    job.typed = true;
    this.save();
  },
  fixQty(job, el) { if (job.quantity !== null && String(el.value) !== String(job.quantity)) el.value = job.quantity; },
  setPrice(job, el) {
    const _v = fieldNumber(el);
    if (_v === undefined) return;
    job.contractor_price = _v === null ? null : String(roundHalfUp(_v));
    this.save();
  },
  jobMeta(job) {
    return [this.isAuto(job) ? `z wymiarów: ${job.area_type_label.split(' (')[0].toLowerCase()}` : '',
      Number(job.effective_material_unit_cost) > 0 ? `materiały ${pln(job.effective_material_unit_cost)}/${job.unit}` : '', job.contractor ?? ''].filter(Boolean).join(', ');
  },
  availableJobs(room, search) {
    const _have = new Set(room.jobs.map((j) => j.job_id));
    const _s = search.trim().toLowerCase();
    return allJobs().filter((j) => !_have.has(j.id) && (!_s || j.name.toLowerCase().includes(_s) || j.stage.toLowerCase().includes(_s)));
  },
  availableGroups(room) {
    const _groups = [];
    for (const j of this.availableJobs(room, '')) {
      let _g = _groups.find((g) => g.stage === j.stage);
      if (!_g) { _g = { stage: j.stage, jobs: [] }; _groups.push(_g); }
      _g.jobs.push(j);
    }
    return _groups;
  },
  // Nowa praca trafia w kolejność etapów — przewiń do niej; praca ręczna dostaje fokus w „Ilość”.
  addJob(j, room) {
    const _job = newQuoteJob(j, room);
    room.jobs.push(_job);
    this.save();
    this.$store.toast.show(`Dodano pracę „${j.name}”.`);
    this.$nextTick(() => {
      document.getElementById('job-' + _job.id)?.scrollIntoView({ block: 'center' });
      if (!this.isAuto(_job)) document.getElementById('qty-' + _job.id)?.focus({ preventScroll: true });
    });
  },
  toAddJob(room) {
    const _box = document.getElementById('add-job-' + room.id);
    if (_box) { _box.open = true; _box.scrollIntoView({ block: 'start' }); }
    document.getElementById('job-search-' + room.id)?.focus({ preventScroll: true });
  },
  removeJob(job, room) {
    this.$store.confirm.ask({
      title: 'Usunąć tę pracę z wyceny?', lines: [`„${job.name}” zniknie z pokoju „${room.name}”.`], ok: 'Usuń pracę', variant: 'danger',
      run: () => { room.jobs = room.jobs.filter((x) => x.id !== job.id); this.save(); },
    });
  },
  addTemplateJobs(t, room) {
    applyTemplate(room, t);
    this.save();
    this.$store.toast.show(`Dodano prace z szablonu „${t.name}”.`);
  },

  // ---------------------------------------------------------- krok 5: wykonawcy
  get jobsCount() { return quoteJobs(this.q).length; },
  get plans() {
    const _src = this.q.id ? planSource(this.q) : null;
    return _src ? Object.entries(_src.matching_plans).map(([key, plan]) => ({ key, plan })) : null;
  },
  get changedNames() { return changedAfterMatching(this.q).map((j) => j.name); },
  get appliedPlan() { return this.plans?.find((p) => p.key === this.q.applied_profile_name) ?? null; },
  // Po zmianie ilości główną akcją jest ponowne zastosowanie tego samego planu.
  planButtonClass(key) {
    if (this.changedNames.length && this.appliedPlan) return key === this.q.applied_profile_name ? 'btn-primary' : 'btn-outline-primary';
    return 'btn-outline-primary'; // cztery równorzędne propozycje — żadna nie jest „domyślna”
  },
  planButtonText(key) { return this.q.applied_profile_name === key ? 'Zastosuj ponownie' : 'Zastosuj'; },
  planColClass(key) { return this.q.applied_profile_name === key ? 'is-applied' : ''; },
  workDays: workDaysText,
  hours: hoursText,
  cumulative(plan) { let _sum = 0; return plan.stage_schedule.map((s) => { _sum += s.duration_hours; return Math.round(_sum * 10) / 10; }); },
  barWidth(plan, s) { return `${Math.max(2, (s.duration_hours / Math.max(plan.summary.makespan_hours, 0.1)) * 100)}%`; },
  askPlan(key, plan) {
    const _again = this.q.applied_profile_name === key;
    this.$store.confirm.ask({
      title: _again ? `Zastosować ponownie plan '${plan.label}'?` : `Zastosować plan '${plan.label}'?`,
      lines: [
        `Przypisze wykonawców do ${plan.assignments.length} ${this.plural(plan.assignments.length, 'pracy', 'prac', 'prac')}; cennik zastąpi ręcznie wpisane ceny ekipy.`,
        `Ceny ekip i koszt materiałów zostaną zamrożone z cennika — późniejsze zmiany cennika nie zmienią tej wyceny.`,
        `Sugerowany termin: ${this.workDays(plan.work_days)} od planowanego startu.`,
      ],
      ok: _again ? 'Zastosuj ponownie' : 'Zastosuj ten plan',
      run: () => {
        applyPlan(this.q, key);
        this.save();
        const _missing = plan.summary.unassigned_job_names;
        this.$store.toast.show(`Zastosowano plan '${plan.label}'.${_missing.length ? ` Bez wykonawcy (${kit.labels.unassigned_reason}): ${_missing.join(', ')}.` : ''}`);
        if (this.manyParts) this.go('termin', { replace: true }); else this.next();
      },
    });
  },
  crewHours(plan, stage) { return plan.stage_schedule.find((s) => s.stage === stage)?.duration_hours; },
  get compareStages() { const _p = this.plans; return _p ? [...new Set(_p.flatMap((x) => x.plan.stage_schedule.map((s) => s.stage)))] : []; },
  get compareRows() {
    const _p = this.plans; if (!_p) return [];
    return quoteJobs(this.q).map((job) => ({
      id: job.id, room: this.q.rooms.find((r) => r.jobs.includes(job)).name, name: job.name, qty: `${dec(job.quantity)} ${job.unit}`,
      cells: _p.map(({ key, plan }) => { const _a = plan.assignments.find((a) => a.quote_job_id === job.id); return { key, text: _a ? `${_a.contractor} — ${pln(_a.price)} · ${hoursText(_a.job_hours)}` : 'brak' }; }),
    }));
  },

  // ---------------------------------------------------------- krok 6: termin
  // Termin i adres zapisują się od razu, jak reszta wyceny; błędne daty czekają na poprawkę (termDirty).
  loadTerm() {
    this.term = { start: this.q.planned_start_on || '', end: this.q.planned_end_on || '', address: this.q.site_address || '' };
    this.termDirty = false;
  },
  setTerm(field, value) { this.term[field] = value; this.termDirty = true; this.saveTerm(); },
  termOk() { if (!this.termDirty || this.saveTerm()) return true; this.toPart('termin'); return false; },
  get suggestedEnd() { return addWorkDays(this.q.planned_start_on, this.q.suggested_work_days); },
  get dateError() {
    if ([this.term.start, this.term.end].some((d) => d && (d < '2000-01-01' || d > '2099-12-31'))) return 'Wpisz datę z lat 2000–2099.';
    if (this.term.start && this.term.end && this.term.end < this.term.start) return 'Termin zakończenia nie może być wcześniejszy niż planowany start.';
    return '';
  },
  saveTerm() {
    if (this.dateError) return false;
    this.q.planned_start_on = this.term.start || null;
    this.q.planned_end_on = this.term.end || null;
    this.q.site_address = this.term.address.trim() || null;
    this.termDirty = false;
    this.save();
    return true;
  },
  useSuggested() {
    this.term.end = this.suggestedEnd;
    this.saveTerm();
    this.$store.toast.show(`Termin zakończenia: ${dateText(this.suggestedEnd)}.`);
  },

  // ---------------------------------------------------------- krok 7–8: sprawdź, wyślij
  get problems() { return this.q.id ? sendProblems(this.q) : []; },
  get sums() { const _t = totals(this.q); const _cost = quoteCost(this.q); return { ..._t, cost: _cost, margin: roundHalfUp(_t.net - _cost) }; },
  get marginLine() { return `marża ${dec(marginPercent(this.q.markup_percent))}%`; },
  // „Wszystkie prace w wycenie”: etap → praca z pokojem, suma etapu, m² łącznie (podłogi).
  get allStages() {
    const _rows = this.q.rooms.flatMap((r) => r.jobs.map((j) => ({ ...j, room: r.name })));
    return byStage(_rows);
  },
  unitPrice(job) { return ikpm.clientUnitPrice(job, this.q.markup_percent); },
  stageSum(g) { return roundHalfUp(g.jobs.reduce((s, j) => s + this.line(j), 0)); },
  get floorTotal() { return roundHalfUp(this.q.rooms.reduce((s, r) => s + roundHalfUp(areaFor(r, 'floor')), 0)); },
  vatLabel() { return vatLabel(this.q); },
  get appliedLabel() { return this.q.applied_profile_name ? kit.labels.matching_profile[this.q.applied_profile_name] : null; },
  get withoutCrew() { return quoteJobs(this.q).filter((j) => !j.contractor).length; },
  setMarkup(el) {
    const _v = fieldNumber(el);
    if (_v === undefined || _v === null || _v < 0 || _v > 1000) return;
    this.q.markup_percent = String(_v);
    this.save();
  },
  setVat(value) { this.q.vat_rate = `${value}.0`; this.save(); this.$store.toast.show('Wycena zaktualizowana.'); },
  hasComments() { return hasClientComments(this.q); },
  get commentRooms() { return this.q.rooms.filter((r) => r.client_comment); },
  send() {
    if (!this.termOk()) return;
    if (this.problems.length) { this.fix(this.problems[0]); return; }
    const _send = () => { const _msg = sendQuote(this.q); go(`screens/quote-show.html?id=${this.q.id}`, _msg); };
    if (!this.manyParts) { _send(); return; } // mały krok „Wyślij” sam jest pytaniem o wysyłkę
    this.$store.confirm.ask({
      title: `Wysłać wycenę do ${this.q.client.email}?`,
      lines: [`Klient dostanie e-mail z PDF i linkiem do oferty: ${pln(this.sums.gross)} brutto, termin zakończenia ${dateText(this.q.planned_end_on)}.`, 'Ceny zostaną zamrożone, a wycenę zmienisz dopiero po kliknięciu „Popraw wycenę”.'],
      ok: 'Wyślij do klienta', run: _send,
    });
  },
  laborUnitCost,
  roomSizeParts,
  clone,
});
