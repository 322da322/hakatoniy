const legacyShipments = [
  {
    id: '11400026000129',
    type: 'Принятое',
    source: 'Система регистрации',
    recipient: 'Марина Ветрова',
    postalCode: '420111',
    address: 'г. Казань, ул. Лунных Писем, д. 12, кв. 8',
    kind: 'Посылка',
    mailCategory: 'Обыкновенное',
    dispatch: 'Наземный',
    weight: 1240,
  },
  {
    id: '11400026000136',
    type: 'Досылаемое',
    source: 'Обработка входящей почты',
    recipient: 'Илья Берестов',
    postalCode: '603000',
    address: 'г. Нижний Новгород, пер. Тихих Конвертов, д. 5',
    kind: 'Письмо',
    mailCategory: 'Заказное',
    dispatch: 'Наземный',
    weight: 42,
  },
  {
    id: '11400026000143',
    type: 'Возвращаемое',
    source: 'Обработка входящей почты',
    recipient: 'Алина Рябцева',
    postalCode: '190000',
    address: 'г. Санкт-Петербург, ул. Бумажных Чаек, д. 7, кв. 2',
    kind: 'Бандероль',
    mailCategory: 'Заказное',
    dispatch: 'Наземный',
    weight: 380,
  },
];

const origins = {
  'Приём': { type: 'Принятое', source: 'Система регистрации' },
  'Досылка почты': { type: 'Досылаемое', source: 'Обработка входящей почты' },
  'Возврат': { type: 'Возвращаемое', source: 'Обработка входящей почты' },
};
const demoAddresses = {
  IN261116000437: { recipient: legacyShipments[0].recipient, postalCode: '420111', address: legacyShipments[0].address },
  IN261116000004: { recipient: legacyShipments[1].recipient, postalCode: '603000', address: legacyShipments[1].address },
  IN261116000001: { recipient: legacyShipments[2].recipient, postalCode: '190000', address: legacyShipments[2].address },
};

const officeDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
});
const storageDateFormatter = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'UTC' });

function officeDate(now = new Date()) {
  const parts = Object.fromEntries(officeDateFormatter.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function addDays(date, days) {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

const demoStartDate = officeDate();
// Таблица заказчика не содержит дат хранения. Эти даты имитируют сведения «Кладовой».
const demoStorageDates = {
  IN261116000437: addDays(demoStartDate, -1),
  IN261116000255: demoStartDate,
  IN261116000288: addDays(demoStartDate, 3),
};

function dispatchStatus(shipment, today) {
  if (shipment.type === origins['Досылка почты'].type) {
    return { code: 'forwarded', eligible: true, label: 'К отправке', reason: 'Оформлен досыл' };
  }
  if (shipment.type === origins['Возврат'].type) {
    return { code: 'returned', eligible: true, label: 'К отправке', reason: 'Оформлен возврат' };
  }

  const date = shipment.storageUntil;
  const timestamp = Date.parse(`${date}T00:00:00Z`);
  if (shipment.type !== origins['Приём'].type || !Number.isFinite(timestamp)
      || new Date(timestamp).toISOString().slice(0, 10) !== date) {
    return { code: 'unknown', eligible: false, label: 'Срок хранения неизвестен', reason: 'Нет даты окончания хранения' };
  }
  if (date < today) {
    return { code: 'expired', eligible: true, label: 'К отправке', reason: 'Срок хранения истёк', date };
  }
  return { code: 'stored', eligible: false, label: 'На хранении', reason: 'Срок хранения ещё действует', date };
}

const localIdPattern = /^(?:IN\d{12}|\d{14})$/;
const internationalIdPattern = /^[A-Z]{2}\d{9}[\dX]?[A-Z]{2}$/;
const shipments = new Map(legacyShipments.map((shipment) => [shipment.id, { ...shipment, hasDemoAddress: true }]));

function readExcelShipments(bytes) {
  const columns = [
    ['Штриховой идентификатор отправления', 'ШПИ'],
    ['Вид отправления'],
    ['Вес, г'],
    ['Сокращенное наименование'],
    ['Категория отправления', 'Категория'],
    ['Способ пересылки'],
    ['Признак происхождения', 'Происхождение'],
  ];
  const normalizeHeader = (value) => String(value).trim().toLowerCase().replace(/ё/g, 'е');
  const workbook = XLSX.read(bytes);
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const [headers = [], ...rows] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: true });
  const normalizedHeaders = headers.map(normalizeHeader);
  const indexes = columns.map((names) => {
    const aliases = names.map(normalizeHeader);
    return normalizedHeaders.findIndex((header) => aliases.includes(header));
  });
  const missingColumn = indexes.indexOf(-1);
  if (missingColumn !== -1) throw new Error(`В таблице отсутствует колонка «${columns[missingColumn][0]}».`);

  const imported = new Map();
  for (const [index, row] of rows.entries()) {
    const values = indexes.map((column) => String(row[column] ?? '').trim());
    if (values.every((value) => !value)) continue;

    const [tracking, kind, grams, shortName, mailCategory, dispatch, origin] = values;
    const id = tracking.toUpperCase();
    const weight = Number(grams.replace(',', '.'));
    if ((!localIdPattern.test(id) && !internationalIdPattern.test(id))
        || !Object.hasOwn(origins, origin) || !Number.isFinite(weight) || weight < 0
        || imported.has(id)) {
      throw new Error(`Проверьте ШПИ, вес и происхождение в строке ${index + 2}.`);
    }

    imported.set(id, {
      id, kind, weight, shortName, mailCategory, dispatch,
      ...origins[origin],
      recipient: '', postalCode: '', address: '',
      ...demoAddresses[id],
      hasDemoAddress: Object.hasOwn(demoAddresses, id),
      storageUntil: demoStorageDates[id],
    });
  }
  if (!imported.size) throw new Error('В таблице нет отправлений.');
  return imported;
}

const byId = (id) => document.getElementById(id);
const searchForm = byId('search-form');
const trackingInput = byId('tracking-number');
const searchError = byId('search-error');
const sampleList = byId('sample-list');
const emptyState = byId('empty-state');
const shipmentDetails = byId('shipment-details');
const shipmentId = byId('shipment-id');
const reviewStatus = byId('review-status');
const sourceNote = byId('source-note');
const recordView = byId('record-view');
const editForm = byId('edit-form');
const confirmButton = byId('confirm-button');
const editButton = byId('edit-button');
const cardNotice = byId('card-notice');
const announcement = byId('announcement');
const dispatchFilter = byId('dispatch-filter');
const dispatchList = byId('dispatch-list');
const dispatchPrev = byId('dispatch-prev');
const dispatchNext = byId('dispatch-next');
const editableFields = ['recipient', 'postalCode', 'address', 'kind', 'weight', 'mailCategory', 'dispatch'];
const numberFormatter = new Intl.NumberFormat('ru-RU');
const savedShipments = new Map();
const sampleButtons = new Map();
const dispatchPageSize = 8;
let currentShipment = null;
let dispatchDay;
let dispatchQueue = [];
let dispatchPage = 0;
let excelShipments = new Map();
let excelMessage = 'Загрузка Excel…';

function renderEditOptions() {
  for (const field of ['kind', 'mailCategory', 'dispatch']) {
    const values = new Set(Array.from(shipments.values(), (shipment) => shipment[field]));
    editForm.elements[field].replaceChildren(...[...values].sort((a, b) => a.localeCompare(b, 'ru'))
      .map((value) => new Option(value, value)));
  }
}

function loadShipment(shipment) {
  let saved = savedShipments.get(shipment.id);
  if (!saved) {
    try {
      saved = JSON.parse(localStorage.getItem(`outgoing-mail:v1:${shipment.id}`));
    } catch {
      // The demo still works when browser storage is unavailable.
    }
  }
  const { category: legacyKind, ...savedFields } = saved ?? {};
  if (legacyKind) savedFields.kind = legacyKind === 'Заказное письмо' ? 'Письмо' : legacyKind;
  return { reviewed: false, ...shipment, ...savedFields };
}

function saveShipment(shipment) {
  const values = { reviewed: shipment.reviewed };
  const original = shipments.get(shipment.id);
  for (const field of editableFields) {
    if (shipment[field] !== original[field]) values[field] = shipment[field];
  }
  savedShipments.set(shipment.id, values);
  try {
    localStorage.setItem(`outgoing-mail:v1:${shipment.id}`, JSON.stringify(values));
    return true;
  } catch {
    return false;
  }
}

function setSearchError(message = '') {
  searchError.textContent = message;
  searchError.hidden = !message;
  if (message) trackingInput.setAttribute('aria-invalid', 'true');
  else trackingInput.removeAttribute('aria-invalid');
}

function setCardNotice(message = '') {
  cardNotice.textContent = message;
  cardNotice.hidden = !message;
}

function missingDetails(shipment) {
  return !shipment.recipient || !shipment.address || shipment.weight <= 0
    || (localIdPattern.test(shipment.id) && !shipment.postalCode);
}

function renderShipmentDispatch() {
  if (!currentShipment) return;

  const status = dispatchStatus(currentShipment, dispatchDay);
  byId('shipment-dispatch').dataset.eligible = String(status.eligible);
  byId('shipment-dispatch-label').textContent = status.label;
  byId('shipment-dispatch-reason').textContent = status.reason;
  byId('shipment-storage').hidden = !status.date;
  if (status.date) {
    const date = byId('shipment-storage-date');
    date.dateTime = status.date;
    date.textContent = storageDateFormatter.format(new Date(`${status.date}T00:00:00Z`));
  }
}

function renderShipment() {
  const found = currentShipment !== null;
  emptyState.hidden = found;
  shipmentDetails.hidden = !found;
  reviewStatus.hidden = !found;
  for (const [id, button] of sampleButtons) {
    if (id === currentShipment?.id) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
  if (!found) return;

  shipmentId.textContent = currentShipment.id;
  byId('shipment-type').textContent = currentShipment.type;
  byId('shipment-source').textContent = currentShipment.source;
  renderShipmentDispatch();
  for (const field of editableFields) byId(`record-${field}`).textContent = currentShipment[field] || 'Не указано';
  if (currentShipment.weight > 0) byId('record-weight').textContent = `${numberFormatter.format(currentShipment.weight)} г`;
  byId('record-shortName').textContent = currentShipment.shortName ?? '';
  byId('short-name-field').hidden = !currentShipment.shortName;
  sourceNote.textContent = currentShipment.hasDemoAddress
    ? 'ФИО получателя и адрес вымышлены.'
    : 'В таблице Excel нет данных получателя. Для демо используйте вымышленные ФИО и адрес.';

  const incomplete = missingDetails(currentShipment);
  const reviewed = currentShipment.reviewed && !incomplete;
  reviewStatus.textContent = incomplete ? 'Нужно дополнить' : reviewed ? 'Данные проверены' : 'Требует проверки';
  reviewStatus.dataset.reviewed = String(reviewed);
  confirmButton.hidden = reviewed || incomplete;
  editButton.textContent = incomplete ? 'Дополнить данные' : 'Исправить данные';
  editButton.classList.toggle('primary', incomplete);
  editButton.classList.toggle('secondary', !incomplete);
}

function closeEditor() {
  editForm.hidden = true;
  recordView.hidden = false;
}

function findShipment(selectedId) {
  announcement.textContent = '';
  refreshDispatchDay();
  if (!editForm.hidden) {
    const message = 'Сохраните или отмените исправления перед новым поиском.';
    searchError.textContent = message;
    searchError.hidden = false;
    announcement.textContent = message;
    return;
  }

  const id = selectedId ?? trackingInput.value.replace(/[\s-]/g, '').toUpperCase().replace(/Е/g, 'E').replace(/Х/g, 'X');
  trackingInput.value = id;
  let error = '';
  if (!id) {
    error = 'Введите идентификатор или отсканируйте штрихкод.';
  } else if (!localIdPattern.test(id) && !internationalIdPattern.test(id)) {
    error = 'Проверьте формат ШПИ. Пример: IN261116000437.';
  }

  const result = error ? undefined : shipments.get(id);
  if (!error && !result) {
    error = excelMessage || 'Отправление с таким номером не найдено. Проверьте номер или повторите сканирование.';
  }
  currentShipment = result ? loadShipment(result) : null;
  setSearchError(error);
  setCardNotice();
  renderShipment();
  if (error) {
    announcement.textContent = error;
    trackingInput.focus();
    trackingInput.select();
  } else if (selectedId) {
    shipmentId.focus();
    announcement.textContent = `Отправление найдено. ${byId('shipment-dispatch-label').textContent}.`;
  } else {
    trackingInput.focus();
    trackingInput.select();
    announcement.textContent = `Отправление ${id} найдено. ${byId('shipment-dispatch-label').textContent}. ${reviewStatus.textContent}.`;
  }
}

function createShipmentButton(id, caption) {
  const button = document.createElement('button');
  const code = document.createElement('span');
  const type = document.createElement('span');
  button.type = 'button';
  button.className = 'sample-button';
  code.className = 'sample-code';
  code.textContent = id;
  type.className = 'sample-type';
  type.textContent = caption;
  button.append(code, type);
  button.addEventListener('click', () => findShipment(id));
  return button;
}

function renderDispatchQueue() {
  const filter = dispatchFilter.value;
  const entries = filter ? dispatchQueue.filter(({ status }) => status.code === filter) : dispatchQueue;
  const lastPage = Math.max(0, Math.ceil(entries.length / dispatchPageSize) - 1);
  dispatchPage = Math.min(dispatchPage, lastPage);
  const start = dispatchPage * dispatchPageSize;
  const end = Math.min(start + dispatchPageSize, entries.length);
  const items = entries.slice(start, end).map(({ id, status }) => {
    const item = document.createElement('li');
    item.append(createShipmentButton(id, status.reason));
    return item;
  });
  dispatchList.replaceChildren(...items);
  dispatchPrev.disabled = dispatchPage === 0;
  dispatchNext.disabled = dispatchPage >= lastPage;
  byId('dispatch-range').textContent = entries.length
    ? `${numberFormatter.format(start + 1)}–${numberFormatter.format(end)} из ${numberFormatter.format(entries.length)}`
    : excelMessage || 'Нет отправлений по этой причине.';
}

function refreshDispatchDay() {
  const today = officeDate();
  if (dispatchDay === today) return;

  dispatchDay = today;
  dispatchQueue = [];
  for (const [id, shipment] of excelShipments) {
    const status = dispatchStatus(shipment, today);
    if (status.eligible) dispatchQueue.push({ id, status });
  }
  for (const [id, button] of sampleButtons) {
    const shipment = shipments.get(id);
    if (shipment.type !== origins['Приём'].type) continue;

    const status = dispatchStatus(shipment, today);
    const caption = status.eligible ? status.reason : status.label;
    button.lastElementChild.textContent = status.date === today ? 'Последний день хранения' : caption;
  }
  byId('dispatch-count').textContent = excelMessage ? '' : numberFormatter.format(dispatchQueue.length);
  renderDispatchQueue();
  renderShipmentDispatch();
}

const sampleIds = [
  'IN261116000437',
  'IN261116000004',
  'IN261116000001',
  'IN261116000255',
  'IN261116000288',
  'IN261116000438',
];

async function loadExcel(file) {
  const status = byId('excel-status');
  const picker = byId('excel-picker');
  const input = byId('excel-file');
  input.disabled = true;
  excelMessage = 'Загрузка Excel…';
  status.textContent = excelMessage;
  renderDispatchQueue();
  try {
    let bytes;
    if (file) {
      bytes = await file.arrayBuffer();
    } else {
      const response = await fetch('testbd.xlsx', { cache: 'no-cache' });
      if (!response.ok) throw new Error('Не удалось загрузить testbd.xlsx.');
      bytes = await response.arrayBuffer();
    }
    excelShipments = readExcelShipments(bytes);
    for (const [id, shipment] of excelShipments) shipments.set(id, shipment);
    renderEditOptions();
    for (const id of sampleIds) {
      if (!excelShipments.has(id)) continue;
      const item = document.createElement('li');
      const button = createShipmentButton(id, shipments.get(id).type);
      sampleButtons.set(id, button);
      item.append(button);
      sampleList.append(item);
    }
    byId('samples-panel').hidden = !sampleButtons.size;
    excelMessage = '';
    status.textContent = `Записей в Excel — ${numberFormatter.format(excelShipments.size)}`;
    picker.hidden = true;
    setSearchError();
  } catch (error) {
    excelMessage = 'Выберите таблицу отправлений (.xlsx).';
    status.textContent = error.message || 'Не удалось прочитать таблицу Excel.';
    picker.hidden = false;
  } finally {
    input.value = '';
    input.disabled = false;
    dispatchDay = undefined;
    refreshDispatchDay();
  }
}

renderEditOptions();
byId('excel-file').addEventListener('change', (event) => {
  const [file] = event.target.files;
  if (file) loadExcel(file);
});
if (location.protocol === 'file:') {
  excelMessage = 'Выберите таблицу отправлений (.xlsx).';
  byId('excel-status').textContent = excelMessage;
  byId('excel-picker').hidden = false;
} else {
  loadExcel();
}
refreshDispatchDay();
setInterval(refreshDispatchDay, 60_000);
document.addEventListener('visibilitychange', refreshDispatchDay);
dispatchFilter.addEventListener('change', () => {
  dispatchPage = 0;
  renderDispatchQueue();
});
dispatchPrev.addEventListener('click', () => {
  dispatchPage -= 1;
  renderDispatchQueue();
});
dispatchNext.addEventListener('click', () => {
  dispatchPage += 1;
  renderDispatchQueue();
});

searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  findShipment();
});
trackingInput.addEventListener('input', () => setSearchError());

editButton.addEventListener('click', () => {
  for (const field of editableFields) editForm.elements[field].value = currentShipment[field];
  if (currentShipment.weight === 0) editForm.elements.weight.value = '';
  const domestic = localIdPattern.test(currentShipment.id);
  const postalCode = editForm.elements.postalCode;
  postalCode.required = domestic;
  postalCode.pattern = domestic ? '[0-9]{6}' : '[A-Za-z0-9 \\-]{2,12}';
  postalCode.maxLength = domestic ? 6 : 12;
  postalCode.inputMode = domestic ? 'numeric' : 'text';
  postalCode.title = domestic ? 'Шесть цифр' : 'От 2 до 12 букв, цифр, пробелов и дефисов';
  setCardNotice();
  recordView.hidden = true;
  editForm.hidden = false;
  editForm.elements.recipient.focus();
});

byId('cancel-button').addEventListener('click', () => {
  closeEditor();
  setSearchError();
  editButton.focus();
});

editForm.addEventListener('submit', (event) => {
  event.preventDefault();
  for (const field of ['recipient', 'postalCode', 'address']) {
    editForm.elements[field].value = editForm.elements[field].value.trim();
  }
  if (!editForm.reportValidity()) return;

  const values = Object.fromEntries(editableFields.map((field) => [field, editForm.elements[field].value]));
  values.weight = editForm.elements.weight.valueAsNumber;
  const changed = editableFields.some((field) => currentShipment[field] !== values[field]);
  let message = 'Данные остались прежними.';
  if (changed) {
    currentShipment = { ...currentShipment, ...values, reviewed: false };
    message = saveShipment(currentShipment) ? 'Исправления сохранены.' : 'Исправления сохранены до закрытия страницы.';
  }

  closeEditor();
  setSearchError();
  renderShipment();
  setCardNotice(message);
  announcement.textContent = message;
  editButton.focus();
});

confirmButton.addEventListener('click', () => {
  currentShipment.reviewed = true;
  const message = saveShipment(currentShipment) ? 'Данные проверены.' : 'Проверка отмечена до закрытия страницы.';
  renderShipment();
  setCardNotice(message);
  announcement.textContent = message;
  editButton.focus();
});
