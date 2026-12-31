"""Локальная приёмка визуализатора. Python 3 и Playwright Chromium, без внешнего трафика."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import sys, json, re, base64, traceback, math, struct, wave, tempfile

output = Path(__file__).resolve().parents[2] / "seo-research"
output.mkdir(exist_ok=True)
D = Path(tempfile.mkdtemp(prefix="pm-visualizer-", dir=output))
print("Кадры и результаты", D)
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 3000
BASE = f"http://127.0.0.1:{PORT}"


def create_fixtures():
    with wave.open(str(D / "test.wav"), "wb") as sound:
        sound.setparams((2, 2, 44100, 0, "NONE", ""))

        def sample(i):
            t = i / 44100
            k = 0.51 + 0.4 * math.cos(15 * t)
            return struct.pack(
                "<hh",
                int(20000 * k * math.sin(math.tau * 83 * t)),
                int(11000 * math.sin(math.tau * 1270 * t) + 2000 * math.cos(math.tau * 6700 * t)),
            )

        sound.writeframes(b"".join(sample(i) for i in range(44100 * 18)))
    (D / "cover.png").write_bytes(
        base64.b64decode(
            page.evaluate(
                """()=>{const c=document.createElement('canvas');c.width=800;c.height=640;const g=c.getContext('2d');const b=g.createLinearGradient(0,0,500,700);b.addColorStop(0,'#1b1552');b.addColorStop(.6,'#a8265c');b.addColorStop(1,'#fb825a');g.fillStyle=b;g.fillRect(0,0,800,640);for(let i=0;i<30;i++){g.strokeStyle='rgba(255,235,211,'+(.96-i*.025)+')';g.lineWidth=4;g.beginPath();g.ellipse(400,320,70+i*5,180,i*.11,0,7);g.stroke()}for(const [x,y,t]of [[0,0,'#00ff00'],[680,0,'#ff0000'],[0,540,'#00ffff'],[680,540,'#ffff00']]){g.fillStyle=t;g.fillRect(x,y,120,100)}return c.toDataURL().split(',')[1]}"""
            )
        )
    )


T, A = "Трек", "Исполнитель"
RATIOS = {"1:1": [1080, 1080], "9:16": [1080, 1920], "16:9": [1920, 1080], "4:5": [1080, 1350]}
MODES = [
    "Кольцо",
    "Полосы",
    "Зеркало",
    "Волна",
    "Пульс",
    "Винил",
    "Частицы",
    "Неон",
    "Плеер",
    "Статика",
    "Размытие",
    "Spectrum",
    "Halo",
    "Pulse Ring",
    "Oscilloscope",
    "Frequency",
    "Minimal Wave",
    "Split Screen",
    "Analog",
    "Gradient",
    "Typography",
    "Radio",
]
CIRCLES = ("Pulse Ring", "Halo")
stage = sys.argv[1] if len(sys.argv) > 1 else "matrix"
assert stage in ("matrix", "controls")
report = {"errors": [], "pageErrors": [], "failedLocalAssets": [], "modes": [], "checks": []}


def save():
    (D / (stage + ".json")).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")


def check(ok, message, detail=None):
    if ok:
        report["checks"].append(message)
    else:
        report["errors"].append([message, detail])
        print("FAIL", message, detail, flush=True)


def ready():
    page.evaluate(
        "() => new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))))"
    )


def btn(s):
    return page.get_by_role("button", name=s, exact=True)


def inp(s):
    if s in ("Обложка в круге", "Шрифт", "Начертание", "Разрешение"):
        return page.locator("label").filter(has_text=s).locator("select")
    return page.get_by_label(s, exact=True)


def hit(s):
    return btn("Переместить надпись «" + s + "»")


def select_mode(s):
    page.locator('section[aria-label="Шаблоны"]').get_by_role("button", name=s, exact=True).click()


def ratio(s):
    page.locator('[aria-label="Пропорции кадра"]').get_by_role("button", name=s, exact=True).click()


def put(s, f):
    inp(s).set_input_files(str(D / f))
    page.get_by_text("Открываем файл…").wait_for(state="hidden")
    ready()


def save_frame(name):
    blob = canvas.evaluate("c=>c.toDataURL('image/png').split(',')[1]")
    (D / (name + ".png")).write_bytes(base64.b64decode(blob))


def get_pixels():
    # Inspect the canvas itself. Editor outlines and the hit targets are separate DOM elements.
    return canvas.evaluate(
        """c=>{
 const w=c.width,h=c.height,g=c.getContext('2d'),d=g.getImageData(0,0,w,h).data,R=c.getBoundingClientRect();
 const reachable=[],blocks=[]
 const hits=[...c.parentElement.querySelectorAll('button[aria-label^="Переместить"]')].map(e=>{
   const r=e.getBoundingClientRect();
   const touched=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)
   reachable.push(touched===e)
   if(touched!==e)blocks.push([touched?.tagName,touched?.className?.toString()?.slice(0,100),touched?.closest('header,nav,footer')?.tagName,r.top,r.height,R.top])
   return [r.left-R.left,r.top-R.top,r.right-R.left,r.bottom-R.top].map((x,i)=>+(x*(i%2?h/R.height:w/R.width)).toFixed(2))
 });
 const m=Array.from({length:6},()=>[0,w,h,0,0]);
 let empty=0
 for(let i=0;i<d.length;i+=4){
  const r=d[i],g=d[i+1],b=d[i+2]; if(!d[i+3])empty++;
  let kind=-1
  if(r>249&&g<6&&b>249)kind=0;
  if(r<6&&g>249&&Math.abs(b-128)<5)kind=1;
  if(r<6&&g>249&&b<6)kind=2;
  if(r>249&&g<6&&b<6)kind=3;
  if(r<6&&g>249&&b>249)kind=4;
  if(r>249&&g>249&&b<6)kind=5;
  if(kind<0)continue;
  const x=i/4%w,y=Math.floor(i/4/w),z=m[kind]
  z[0]++;z[1]=Math.min(z[1],x);z[2]=Math.min(z[2],y);z[3]=Math.max(z[3],x);z[4]=Math.max(z[4],y)
 }
 return {id:c.ariaLabel,dim:[w,h],hits,m,empty,reachable,blocks}
 }"""
    )


def within_box(box, bounds, tol=4):
    return (
        bounds[0] - tol <= box[0] < box[2] <= bounds[2] + tol
        and bounds[1] - tol <= box[1] < box[3] <= bounds[3] + tol
    )


def color_check(data, tag):
    w, h = data["dim"]
    check(len(data["hits"]) == 2, tag + " both hit targets", data["hits"])
    for i, box in enumerate(data["hits"]):
        count, *ink = data["m"][i]
        name = tag + " " + [T, A][i]
        check(within_box(box, [0, 0, w, h], 2), name + " in frame", box)
        check(count > 8 and within_box(ink, box), name + " colored pixels in target", [count, box, ink])


def setup():
    page.goto(BASE + "/tools/music-visualizer", wait_until="domcontentloaded", timeout=120000)
    page.add_style_tag(content="nextjs-portal {display:none !important}")
    create_fixtures()
    canvas.wait_for(timeout=90000)
    page.wait_for_function(
        """()=>document.querySelector('canvas[aria-label^="Видео,"]').getContext('2d').getImageData(5,5,1,1).data[3]>0""",
        timeout=45000,
    )
    page.evaluate("()=>document.fonts.ready")
    print("fonts", flush=True)
    ready()
    if btn("Понятно").is_visible():
        btn("Понятно").click()
    names = page.locator('section[aria-label="Шаблоны"] button').all_inner_texts()
    check([x.strip() for x in names] == MODES, "22 templates available", names)
    put("Выбрать трек", "test.wav")
    print("audio", flush=True)
    inp("Заменить трек").wait_for(state="attached")
    put("Добавить обложку", "cover.png")
    inp("Сменить фото").wait_for(state="attached")
    inp("Название трека").fill("Рассвет")
    inp("Артист").fill("Полюс")
    inp("Позиция в видео").fill("2.5")
    for role, col in [(T, "#ff00ff"), (A, "#00ff80")]:
        btn(role).click()
        inp("Цвет надписи HEX").fill(col)
        inp("Цвет надписи HEX").press("Tab")
    ready()
    expect(hit(T)).to_be_visible(timeout=12000)
    expect(hit(A)).to_be_visible(timeout=12000)
    page.wait_for_function(
        """()=>getComputedStyle(document.querySelector('button[aria-label^="Переместить"]')).position==='absolute'""",
        timeout=30000,
    )
    print("Ready", stage, flush=True)


def matrix():
    for n, dim in RATIOS.items():
        ratio(n)
        for i, name in enumerate(MODES, 1):
            select_mode(name)
            ready()
            file = f'{i:02}-{name.replace(" ","-")}-{n.replace(":","x")}'
            canvas.scroll_into_view_if_needed()
            data = get_pixels()
            if data["blocks"]:
                check(False, file + " blocked before centering", data["blocks"])
                page.screenshot(path=str(D / ("obstruction-" + file + ".jpg")), quality=80)
                canvas.evaluate("c=>c.scrollIntoView({block:'center',behavior:'instant'})")
                ready()
                before = data["blocks"]
                data = get_pixels()
                data["beforeCentering"] = before
            check(all(data["reachable"]), file + " both reachable", data["blocks"])
            data["file"] = file + ".png"
            check(
                data["id"] == f"Видео, {name}, {n}" and data["dim"] == dim and not data["empty"],
                file + " canvas",
                [data["id"], data["dim"], data["empty"]],
            )
            color_check(data, file)
            save_frame(file)
            if name in CIRCLES:
                check(inp("Обложка в круге").input_value() == "fit", file + " fit by default")
                check(min(x[0] for x in data["m"][2:]) > 30, file + " four markers fit", data["m"][2:])
                inp("Обложка в круге").select_option("crop")
                ready()
                crop = get_pixels()
                data["crop"] = crop["m"][2:]
                check(
                    sum(x[0] for x in crop["m"][2:]) < sum(x[0] for x in data["m"][2:]) / 2,
                    file + " crop removes corners",
                    data["crop"],
                )
                save_frame("crop-" + file)
                inp("Обложка в круге").select_option("fit")
                ready()
            elif name == "Кольцо":
                check(inp("Обложка в круге").count() == 0, file + " legacy mode")
            report["modes"].append(data)
            if i % 5 == 0:
                save()
        save()
        print(n, len(report["modes"]), "frames", len(report["errors"]), "issues", flush=True)
    check(len(report["modes"]) == 88, "all 88 previews")


def controls():
    def center(b):
        return (b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)

    def rect(role):
        return hit(role).bounding_box()

    def at(role):
        x, y = center(rect(role))
        v = canvas.bounding_box()
        return ((x - v["x"]) / v["width"], (y - v["y"]) / v["height"])

    def close(pt, exp, tol=0.005):
        return all(abs(a - b) <= tol for a, b in zip(pt, exp))

    def view():
        canvas.scroll_into_view_if_needed()
        ready()

    def drag(role, to, tool="mouse", guide=False):
        view()
        c = canvas.bounding_box()
        box = rect(role)
        x, y = center(box)
        bias = min(12, box["width"] * 0.15)
        x += bias
        xx, yy = c["x"] + to[0] * c["width"] + bias, c["y"] + to[1] * c["height"]
        before_view = page.evaluate("()=>window.scrollY")
        before_p = inp("Позиция в видео").input_value()
        if tool == "touch":
            cds = ctx.new_cdp_session(page)

            def touch(kind, pts):
                cds.send("Input.dispatchTouchEvent", {"type": "touch" + kind, "touchPoints": pts})

            touch("Start", [{"x": x, "y": y}])
            for n in range(1, 8):
                touch("Move", [{"x": x + (xx - x) * n / 7, "y": y + (yy - y) * n / 7}])
            ready()
            touch("End", [])
            cds.detach()
        else:
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(xx, yy, steps=6)
            ready()
            if guide:
                check(canvas.locator("..").locator("i").count() == 2, "both center helpers present")
            page.mouse.up()
        ready()
        check(
            inp("Позиция в видео").input_value() == before_p and not btn("Пауза").count(),
            tool + " did not toggle playback or seek",
        )
        check(before_view == page.evaluate("()=>window.scrollY"), tool + " did not displace page")
        check(btn(role).get_attribute("aria-pressed") == "true", tool + " selects " + role)
        if guide:
            check(canvas.locator("..").locator("i").count() == 0, "guides disappear")
        if 0.15 < to[0] < 0.85 and 0.15 < to[1] < 0.85:
            check(close(at(role), to, 0.015), tool + " follows initial grab offset " + role, [at(role), to])

    def visible(t, a, tag):
        ready()
        data = get_pixels()
        actual = [hit(r).count() == 1 for r in (T, A)]
        pixels = [v[0] > 8 for v in data["m"][:2]]
        check(actual == [t, a] and pixels == [t, a], tag, [actual, pixels, data["m"][:2]])

    def edge(role):
        d = get_pixels()
        box = d["hits"][0 if role == T else 1]
        check(0 <= box[0] < 8 and 0 <= box[1] < 8, "drag clamped at edge " + role, box)
        color_check(d, "clamped")

    select_mode("Pulse Ring")
    ratio("1:1")
    view()
    initial = at(T), at(A)
    check(
        hit(T).evaluate(
            "e => getComputedStyle(e).touchAction==='none' && getComputedStyle(e).cursor==='grab'"
        ),
        "hit zone is draggable",
    )
    hidden = []
    for role in [T, A]:
        hit(role).click()
        check(btn(role).get_attribute("aria-pressed") == "true", "click selects " + role)
        btn("Скрыть надпись «" + role + "»").click()
        visible(role != T, role != A, "only " + role + " hidden")
        btn("Показать надпись «" + role + "»").click()
        visible(True, True, "restore " + role)
    btn("Скрыть обе").click()
    visible(False, False, "both hidden")
    save_frame("controls-hidden")
    btn("Показать обе").click()
    visible(True, True, "both restored")
    inp("Таймер и прогресс").uncheck()
    drag(T, (0.503, 0.503), guide=True)
    check(close(at(T), (0.5, 0.5), 0.002), "center snap with timer hidden", at(T))
    check(close(at(A), initial[1]), "artist unaffected by title movement")
    color_check(get_pixels(), "title above artwork")
    drag(A, (0.44, 0.32), "touch")
    color_check(get_pixels(), "independent touch position above artwork")
    save_frame("controls-over-cover")
    saved = at(T), at(A)
    for n in ("4:5", "9:16", "16:9", "1:1"):
        ratio(n)
        view()
        if n != "1:1":
            check(not close(at(T), saved[0]), "separate initial position " + n, at(T))
            if n == "4:5":
                drag(T, (0.55, 0.65))
        else:
            check(
                close(at(T), saved[0]) and close(at(A), saved[1]),
                "per-ratio positions restored",
                [at(T), at(A)],
            )
    select_mode("Analog")
    view()
    check(not close(at(T), saved[0]), "separate initial position on another template")
    select_mode("Pulse Ring")
    view()
    check(close(at(T), saved[0]) and close(at(A), saved[1]), "per-template positions restored")
    hit(T).press("ArrowRight")
    ready()
    dx = (at(T)[0] - saved[0][0]) * 1080
    check(abs(dx - 1) < 0.15, "arrow moves one video pixel", dx)
    hit(T).press("Shift+ArrowUp")
    ready()
    dy = (at(T)[1] - saved[0][1]) * 1080
    check(abs(dy + 10) < 0.15, "shift moves ten video pixels", dy)
    hit(T).press("Home")
    ready()
    check(close(at(T), initial[0]) and close(at(A), saved[1]), "Home resets only selected role")
    drag(T, (-0.08, -0.08))
    edge(T)
    save_frame("controls-clamped")
    btn("Сбросить положение").click()
    ready()
    check(close(at(T), initial[0]) and close(at(A), saved[1]), "position reset preserves artist")
    for r, font, style, val, col in [
        (T, "raleway", "boldItalic", "140", "#ff00ff"),
        (A, "manrope", "regular", "85", "#00ff80"),
    ]:
        btn(r).click()
        inp("Шрифт").select_option(font)
        inp("Начертание").select_option(style)
        inp("Размер надписи").fill(val)
        ready()
    for r, font, style, val, col in [
        (T, "raleway", "boldItalic", "140", "#ff00ff"),
        (A, "manrope", "regular", "85", "#00ff80"),
    ]:
        btn(r).click()
        ready()
        got = [inp(k).input_value() for k in ("Шрифт", "Начертание", "Размер надписи", "Цвет надписи HEX")]
        check(got == [font, style, val, col], "independent controls " + r, got)
    btn("Надпись #ff557a").click()
    ready()
    check(inp("Цвет надписи HEX").input_value() == "#ff557a", "palette selection")
    btn("Цвет по шаблону").click()
    ready()
    check(inp("Цвет надписи HEX").input_value() == "", "return artist to template color")
    btn(T).click()
    ready()
    check(
        inp("Цвет надписи HEX").input_value() == "#ff00ff", "title color preserved after artist color reset"
    )
    btn(A).click()
    inp("Цвет надписи HEX").fill("00ff80")
    inp("Цвет надписи HEX").press("Tab")
    ready()
    check(inp("Цвет надписи HEX").input_value() == "#00ff80", "normalize unprefixed HEX")
    save_frame("controls-manual")
    inp("Название трека").fill(" ")
    inp("Артист").fill("")
    visible(False, False, "empty and whitespace do not produce placeholders")
    long_title = "Сияние полярных звёзд над ночными улицами большого северного города"
    inp("Название трека").fill(long_title)
    visible(True, False, "only long Cyrillic title")
    inp("Артист").fill("Полюс")
    btn(T).click()
    inp("Размер надписи").fill("160")
    for name in ["Кольцо", "Pulse Ring", "Split Screen", "Typography"]:
        select_mode(name)
        for n in RATIOS:
            ratio(n)
            view()
            data = get_pixels()
            color_check(data, "long title " + name + " " + n)
            save_frame("controls-long-" + name.replace(" ", "-") + "-" + n.replace(":", "x"))
            if name == "Typography" and n == "4:5":
                drag(T, (0.5, 0.51))
                color_check(get_pixels(), "kinetic overlay on artwork")
                save_frame("controls-kinetic-over-cover")
    select_mode("Pulse Ring")
    ratio("1:1")
    view()
    inp("Логотип").set_input_files(
        {"name": "test-logo.png", "mimeType": "image/png", "buffer": (D / "cover.png").read_bytes()}
    )
    btn("Убрать файл test-logo.png").wait_for()
    ready()

    def logo_colors():
        return canvas.evaluate(
            """c=>{
  const a=c.getContext('2d').getImageData(c.width-164,46,124,96).data;
  let n=0;for(let i=0;i<a.length;i+=4) if(a[i]<6&&a[i+1]>249&&a[i+2]<6)n++
  return n
  }"""
        )

    check(logo_colors() > 10, "logo in top right", logo_colors())
    save_frame("controls-logo")
    first = get_pixels()
    put("Сменить фото", "cover.png")
    put("Заменить трек", "test.wav")
    expect(inp("Позиция в видео")).to_have_value("0")
    inp("Позиция в видео").fill("2.5")
    ready()
    after = get_pixels()
    check(
        first["m"] == after["m"] and first["hits"] == after["hits"],
        "same files reload without changing visible result",
        [first["hits"], after["hits"]],
    )
    check(
        inp("Название трека").input_value() == long_title
        and inp("Артист").input_value() == "Полюс"
        and logo_colors() > 10,
        "materials and text retained",
    )
    btn("Сбросить все надписи").click()
    ready()
    for r in (T, A):
        btn(r).click()
        ready()
        got = [inp(k).input_value() for k in ("Шрифт", "Начертание", "Размер надписи", "Цвет надписи HEX")]
        check(got == ["auto", "auto", "100", ""], "all labels reset " + r, got)
    check(
        inp("Название трека").input_value() == long_title
        and inp("Артист").input_value() == "Полюс"
        and logo_colors() > 10,
        "reset leaves text and materials",
    )
    btn("Убрать файл test-logo.png").click()
    ready()
    check(logo_colors() == 0, "logo removed")
    inp("Название трека").fill("Рассвет")
    view()
    check(
        close(at(T), initial[0]) and close(at(A), initial[1]),
        "original positions restored after general reset",
        [at(T), at(A), initial],
    )


with sync_playwright() as pw:
    b = pw.chromium.launch(headless=True)
    ctx = b.new_context(
        viewport={"width": 1440, "height": 1000},
        has_touch=True,
        reduced_motion="reduce",
        service_workers="block",
        extra_http_headers={"DNT": "1"},
    )
    ctx.route(
        "**/*",
        lambda route: route.continue_() if route.request.url.startswith(BASE + "/") else route.abort(),
    )
    if hasattr(ctx, "route_web_socket"):
        ctx.route_web_socket(
            "**/*",
            lambda ws: ws.connect_to_server()
            if ws.url.startswith(f"ws://127.0.0.1:{PORT}/")
            else ws.close(),
        )
    page = ctx.new_page()
    page.set_default_timeout(12000)
    page.on(
        "pageerror",
        lambda e: (
            report["pageErrors"].append(str(e)[:350]),
            print("page error", str(e)[:200], flush=True),
        ),
    )
    page.on(
        "response",
        lambda r: report["failedLocalAssets"].append([r.status, r.url.split("?")[0]])
        if r.status >= 400 and r.url.startswith(BASE + "/")
        else None,
    )
    canvas = page.locator('canvas[aria-label^="Видео,"]')
    try:
        setup()
        if stage == "matrix":
            matrix()
        else:
            controls()
    except Exception as e:
        print("Exception", str(e)[:800], flush=True)
        report["errors"].append(["exception", traceback.format_exc()[-2000:]])
        try:
            page.screenshot(path=str(D / (stage + "-failure.jpg")), quality=82, timeout=4000)
        except Exception:
            pass
        raise
    finally:
        save()
        print(
            "Result",
            stage,
            len(report["modes"]),
            len(report["checks"]),
            len(report["errors"]),
            report["pageErrors"][:2],
            report["failedLocalAssets"][:3],
            flush=True,
        )
        b.close()
    if report["errors"] or report["pageErrors"] or report["failedLocalAssets"]:
        sys.exit(1)
