const flights = [
  ['VJ 103', 'SGN → HAN', 'VN-A321', '20:45', 'S12', 'Đang phục vụ', 'blue'],
  ['VJ 218', 'SGN → DAD', 'VN-A526', '21:10', 'S08', 'Cần chú ý', 'amber'],
  ['VJ 325', 'SGN → PQC', 'VN-A642', '21:25', 'S15', 'Đang phục vụ', 'blue'],
  ['VJ 412', 'SGN → CXR', 'VN-A510', '21:40', 'S04', 'Sẵn sàng', 'green'],
  ['VJ 567', 'SGN → HUI', 'VN-A683', '22:05', 'S21', 'Đang phục vụ', 'blue'],
  ['VJ 890', 'SGN → BKK', 'VN-A535', '22:30', 'S06', 'Sẵn sàng', 'green'],
];
const $ = (id) => document.getElementById(id);
const search = $('search');
function render() {
  const visible = flights.filter((flight) => flight[0].toLowerCase().includes(search.value.toLowerCase()));
  $('flights').innerHTML = visible.map((f) => `<tr><td><b>${f[0]}</b><small>Vietjet Air</small></td><td><b>${f[1]}</b><small>Chuyến bay đi</small></td><td>${f[2]}</td><td><b>${f[3]}</b><small>Hôm nay</small></td><td>${f[4]}</td><td><span class="badge ${f[6]}"><i></i>${f[5]}</span></td><td class="dots">···</td></tr>`).join('');
  $('count').textContent = `${visible.length} chuyến bay`;
}
render();
search.addEventListener('input', render);
let timers = [];
function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
function clearTimers() { timers.forEach(clearTimeout); timers = []; }
function target(element, number, message, detail) {
  const rect = element.getBoundingClientRect();
  const focus = $('focus');
  focus.style.cssText = `left:${rect.left - 5}px;top:${rect.top - 5}px;width:${rect.width + 10}px;height:${rect.height + 10}px`;
  $('focus-number').textContent = number;
  $('cursor').style.transform = `translate(${rect.left + rect.width * .65}px, ${rect.top + rect.height * .55}px)`;
  $('agent-message').textContent = message;
  $('detail-text').textContent = detail;
}
function stop() {
  clearTimers();
  $('overlay').hidden = true;
  $('agent-bar').hidden = true;
  $('start').disabled = false;
}
$('stop').addEventListener('click', stop);
$('details-toggle').addEventListener('click', () => {
  const expanded = $('details-toggle').getAttribute('aria-expanded') === 'true';
  $('details-toggle').setAttribute('aria-expanded', String(!expanded));
  $('details-toggle').setAttribute('aria-label', expanded ? 'Mở chi tiết' : 'Thu gọn chi tiết');
  $('details').hidden = expanded;
});
$('start').addEventListener('click', () => {
  clearTimers();
  search.value = '';
  render();
  $('start').disabled = true;
  $('overlay').hidden = false;
  $('agent-bar').hidden = false;
  $('details').hidden = true;
  $('details-toggle').setAttribute('aria-expanded', 'false');
  target(document.querySelector('.section-heading'), '1', 'Đang quan sát...', 'Quan sát danh sách chuyến bay đang hoạt động.');
  later(() => target(search, '2', 'Đang tìm chuyến bay...', 'Chọn ô tìm kiếm chuyến bay VJ 218.'), 1700);
  later(() => { search.value = 'VJ 218'; render(); target(search, '2', 'Đang tìm chuyến bay...', 'Nhập số hiệu chuyến bay VJ 218.'); }, 3300);
  later(() => target(document.querySelector('#flights tr'), '3', 'Đang kiểm tra trạng thái...', 'Đọc trạng thái của chuyến bay VJ 218.'), 4900);
  later(() => { $('agent-message').textContent = 'VJ 218 · Cần chú ý'; $('detail-text').textContent = 'Đã tìm thấy chuyến bay VJ 218, trạng thái hiện tại là Cần chú ý.'; }, 6800);
  later(stop, 10500);
});
window.addEventListener('resize', () => { if (!$('overlay').hidden) stop(); });
