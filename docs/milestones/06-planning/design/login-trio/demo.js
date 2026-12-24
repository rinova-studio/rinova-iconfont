// 本地评审共用的表单与时间轴。三个场景各自定义进退场。
const $ = selector => document.querySelector(selector)
const theme = document.body.className
const icons = {
  eye: '<path d="M2 12Q12-3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3.5"/>',
  arrow: '<path d="M3 12h17m-7-7 7 7-7 7"/>',
  replay: '<path d="M3.5 4v6h6M4 10a8.5 8.5 0 1 1 1 7"/>',
  check: '<path pathLength="1" d="m4 13 5 5L21 6"/>',
}
function icon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" class="icon">' + icons[name] + '</svg>'
}
const versions = [
  ['blue', 'index.html', '钢笔蓝图'],
  ['orbit', 'orbit.html', '图标星轨'],
  ['flight', 'flight.html', '纸飞机'],
]
const links = versions.map(([key, url, name], i) => {
  const letter = 'ABC'[i]
  return '<a href="' + url + '" aria-label="' + letter + ' ' + name + '" ' +
    (theme === key ? 'aria-current="page"' : '') + '>' + letter + '<span>' + name + '</span></a>'
}).join('')

document.querySelector('main').insertAdjacentHTML('beforeend', `
  <section class="panel">
    <form novalidate autocomplete="off">
      <div class="intro">
        <h1>${$('main').dataset.heading}</h1>
        <p>${$('main').dataset.copy || ''}</p>
      </div>
      <div class="fields">
        <div class="field">
          <label for="account">账号</label>
          <input id="account" required value="demo" spellcheck="false" autocapitalize="off"
                 placeholder="输入账号" aria-describedby="account-error">
          <small id="account-error"></small>
        </div>
        <div class="field">
          <label for="password">密码</label>
          <div class="secret">
            <input id="password" type="password" autocomplete="new-password" required
                   value="demo1234" placeholder="输入密码" aria-describedby="password-error">
            <button id="eye" type="button" aria-label="显示密码" aria-pressed="false">${icon('eye')}</button>
          </div>
          <small id="password-error"></small>
        </div>
        <button id="login" type="submit"><span>登录</span>${icon('arrow')}</button>
      </div>
      <p class="policy">账号由管理员统一创建，不支持公开注册。</p>
    </form>
    <div class="result" hidden>
      ${icon('check')}
      <h2 tabindex="-1">登录成功</h2>
      <button id="again">${icon('replay')}再体验一次</button>
    </div>
  </section>`)

document.body.insertAdjacentHTML('beforeend', `
  <footer>
    <span class="demo">离线演示</span>
    <nav aria-label="选择登录页方案">${links}</nav>
    <div class="transport">
      <button id="slow" aria-pressed="false" title="半速播放">慢放</button>
      <button id="replay">${icon('replay')}重播入场</button>
    </div>
  </footer>`)

// 按项目正面点阵标志的 24 格矩阵排布。
const rows = ['######..#########..#####','######.............#####','######..#########..#####',
  '######..................','######..#########.......','######....#########.....',
  '######.....#########....','######......##########..','######.......##########.']
let mark = ''
for (let i = 0; i < 24; i++) {
  const row = rows[i < 6 ? 0 : i < 11 ? 1 : i < 17 ? 2 : i < 19 ? 3 : i - 15]
  for (let j = 0; j < 24; j++) {
    if (row[j] === '#') mark += `<circle cx="${j+.5}" cy="${i+.5}" r=".4275" opacity="${j>=19 && i<11 ? .72 : 1}"/>`
  }
}
$('.brand').innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + mark +
  '</svg><strong>Rinova</strong> Iconfont'

const form = $('form'), result = $('.result'), login = $('#login'), eye = $('#eye')
const password = $('#password'), fields = [$('#account'), password]
function reveal(show) {
  password.type = show ? 'text' : 'password'
  eye.setAttribute('aria-pressed', String(show))
  eye.setAttribute('aria-label', show ? '隐藏密码' : '显示密码')
  eye.innerHTML = icon('eye').replace('</svg>', show ? '<path d="M3 3l18 18"/></svg>' : '</svg>')
}
eye.onclick = () => reveal(password.type === 'password')
function error(field, message = '') {
  field.setAttribute('aria-invalid', String(!!message))
  $('#' + field.id + '-error').textContent = message
}
fields.forEach(field => field.oninput = () => error(field))

const reduce = matchMedia('(prefers-reduced-motion: reduce)')
const range = (t, start = 0, duration = 1) => Math.max(0, Math.min(1, (t - start) / duration))
const ease = x => 1 - (1 - x) ** 3
const smooth = x => x * x * (3 - 2 * x)
function show(el, opacity, transform = '') {
  el.style.opacity = opacity
  el.style.transform = transform
}

let frame, speed = 1
function play(render, duration, finish) {
  cancelAnimationFrame(frame)
  let elapsed = 0, previous = performance.now()
  function step(now) {
    elapsed += Math.max(0, now - previous) * speed
    previous = now
    const t = reduce.matches ? 1 : range(elapsed / duration)
    render(t)
    if (t < 1) frame = requestAnimationFrame(step)
    else finish?.()
  }
  step(previous)
}

function start(scene) {
  const slow = $('#slow')
  slow.onclick = () => {
    speed = speed === 1 ? .5 : 1
    slow.setAttribute('aria-pressed', String(speed === .5))
  }
  const motion = () => { slow.hidden = reduce.matches }
  motion()
  reduce.addEventListener('change', motion)

  function restart(event) {
    form.reset()
    form.inert = false
    reveal(false)
    fields.forEach(field => error(field))
    result.hidden = true
    login.disabled = false
    $('#login span').textContent = '登录'
    if (event) {
      window.scrollTo(0, 0)
      if (!event.detail) login.focus({preventScroll:true})
    }
    play(scene.enter, scene.duration)
  }
  $('#replay').onclick = $('#again').onclick = restart
  form.onsubmit = event => {
    event.preventDefault()
    if (form.inert) return
    const missing = fields.filter(field => !field.value.trim())
    if (missing.length) {
      missing.forEach(field => error(field, field === password ? '请输入密码' : '请输入账号'))
      missing[0].focus()
      return
    }
    form.inert = true
    login.disabled = true
    $('#login span').textContent = '登录中…'
    scene.enter(1)
    play(t => {
      scene.exit(t)
      const finish = ease(range(t, .63, .37))
      result.hidden = !finish
      show(result, finish, 'translateY(' + 12*(1-finish) + 'px)')
      $('.result path').style.strokeDashoffset = 1 - smooth(range(t,.66,.28))
    }, scene.outDuration, () => $('h2').focus())
  }
  restart()
}
