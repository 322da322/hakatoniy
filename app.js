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
const localIdPattern = /^(?:IN\d{12}|\d{14})$/;
const internationalIdPattern = /^[A-Z]{2}\d{9}[\dX]?[A-Z]{2}$/;
const shipments = new Map(legacyShipments.map((shipment) => [shipment.id, { ...shipment, hasDemoAddress: true }]));

for (const [id, kind, weight, shortName, mailCategory, dispatch, origin] of customerShipmentRows) {
  shipments.set(id, {
    id, kind, weight, shortName, mailCategory, dispatch,
    ...origins[origin],
    recipient: '', postalCode: '', address: '',
    ...demoAddresses[id],
    hasDemoAddress: Object.hasOwn(demoAddresses, id),
  });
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
const editableFields = ['recipient', 'postalCode', 'address', 'kind', 'weight', 'mailCategory', 'dispatch'];
const weightFormatter = new Intl.NumberFormat('ru-RU');
const savedShipments = new Map();
const sampleButtons = new Map();
let currentShipment = null;

for (const field of ['kind', 'mailCategory', 'dispatch']) {
  const options = new Set(Array.from(shipments.values(), (shipment) => shipment[field]));
  for (const value of [...options].sort((a, b) => a.localeCompare(b, 'ru'))) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    editForm.elements[field].append(option);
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
  for (const field of editableFields) values[field] = shipment[field];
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
  for (const field of editableFields) byId(`record-${field}`).textContent = currentShipment[field] || 'Не указано';
  if (currentShipment.weight > 0) byId('record-weight').textContent = `${weightFormatter.format(currentShipment.weight)} г`;
  byId('record-shortName').textContent = currentShipment.shortName ?? '';
  byId('short-name-field').hidden = !currentShipment.shortName;
  sourceNote.textContent = currentShipment.hasDemoAddress
    ? 'ФИО получателя и адрес вымышлены.'
    : 'В тестовой базе нет данных получателя. Для демо используйте вымышленные ФИО и адрес.';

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

function findShipment(sampleId) {
  announcement.textContent = '';
  if (!editForm.hidden) {
    const message = 'Сохраните или отмените исправления перед новым поиском.';
    searchError.textContent = message;
    searchError.hidden = false;
    announcement.textContent = message;
    return;
  }

  const id = sampleId ?? trackingInput.value.replace(/[\s-]/g, '').toUpperCase().replace(/Е/g, 'E').replace(/Х/g, 'X');
  trackingInput.value = id;
  let error = '';
  if (!id) {
    error = 'Введите идентификатор или отсканируйте штрихкод.';
  } else if (!localIdPattern.test(id) && !internationalIdPattern.test(id)) {
    error = 'Проверьте формат ШПИ. Пример из тестовой базы: IN261116000437.';
  }

  const result = error ? undefined : shipments.get(id);
  if (!error && !result) error = 'Отправление с таким номером не найдено. Проверьте номер или повторите сканирование.';
  currentShipment = result ? loadShipment(result) : null;
  setSearchError(error);
  setCardNotice();
  renderShipment();
  if (error) {
    announcement.textContent = error;
    trackingInput.focus();
    trackingInput.select();
  } else if (sampleId) {
    shipmentId.focus();
    announcement.textContent = 'Отправление найдено.';
  } else {
    trackingInput.focus();
    trackingInput.select();
    announcement.textContent = `Отправление ${id} найдено. ${reviewStatus.textContent}.`;
  }
}

for (const sampleId of Object.keys(demoAddresses)) {
  const shipment = shipments.get(sampleId);
  const item = document.createElement('li');
  const button = document.createElement('button');
  const code = document.createElement('span');
  const type = document.createElement('span');
  button.type = 'button';
  button.className = 'sample-button';
  code.className = 'sample-code';
  code.textContent = shipment.id;
  type.className = 'sample-type';
  type.textContent = shipment.type;
  button.append(code, type);
  button.addEventListener('click', () => findShipment(shipment.id));
  sampleButtons.set(shipment.id, button);
  item.append(button);
  sampleList.append(item);
}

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
