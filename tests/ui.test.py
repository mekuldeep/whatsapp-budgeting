"""Checks the screens in Chrome. Needs: pip install playwright. Run: npm run test:ui"""
import asyncio, os, subprocess
from playwright.async_api import async_playwright

async def main():
    srv = subprocess.Popen(['node', 'tests/stub-server.mjs'], env={**os.environ, 'PORT': '8137'}, stdout=subprocess.PIPE)
    srv.stdout.readline()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(channel='chrome', args=['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
            c = await b.new_context(viewport={'width': 1360, 'height': 820}, permissions=['microphone', 'camera'])
            g = await c.new_page(); errs = []
            c.on('weberror', lambda e: errs.append(str(e.error)))
            g.on('console', lambda m: errs.append(m.text) if 'Content Security' in m.text else None)
            await g.goto('http://localhost:8137/'); await g.wait_for_selector('#join:not([hidden])')
            await g.wait_for_timeout(3800); await g.screenshot(path='/tmp/u1.png')
            assert await g.locator('#f-num').is_hidden() and await g.locator('#f-name1').is_hidden(); await g.screenshot(path='/tmp/s1.png')
            await g.fill('#f-mail', 'kuldeep@example.com'); await g.click('#join .primary'); await g.wait_for_selector('.err:has-text("create one")'); await g.click('#join-switch'); assert await g.input_value('#f-mail') == 'kuldeep@example.com'; await g.fill('#f-mail', '')
            await g.fill('#f-num', '9000000000'); await g.click('#join .primary'); assert await g.locator('#step1').is_visible()  # the name is required
            await g.fill('#f-name1', 'Kuldeep'); await g.click('#join .primary'); assert await g.locator('#step1').is_visible()  # and so is the email
            await g.fill('#f-mail', 'kuldeep@example.com'); await g.screenshot(path='/tmp/otp1.png'); await g.click('#join .primary'); await g.wait_for_selector('#step2:not([hidden])')
            await g.fill('#f-otp', '111111'); await g.click('#join .primary'); await g.wait_for_selector('.err:has-text("not right")'); await g.screenshot(path='/tmp/otp2.png'); await g.fill('#f-otp', '123456'); await g.click('#join .primary'); await g.wait_for_selector('.starters')
            async def say(t, want):
                await g.fill('#text', t); await g.press('#text', 'Enter'); await g.wait_for_selector(f'#thread .bot:has-text("{want}")')
            await say('Create a Food budget of 5000', 'Budget created'); await say('<img src=x onerror=alert(1)> 20', 'Noted')
            await say('lunch 180', '₹4,820 left')
            await g.click('#mic'); await g.wait_for_selector('#rec:not([hidden])'); await g.wait_for_timeout(1500); await g.screenshot(path='/tmp/u2.png'); await g.click('#recok'); await g.wait_for_selector('#thread .bot:has-text("auto 90")')
            await g.click('#photo'); await g.wait_for_timeout(300); await g.screenshot(path='/tmp/c1.png')
            async with g.expect_file_chooser() as fc: await g.click('#upload')
            await (await fc.value).set_files('/tmp/u1.png'); await g.wait_for_selector('#thread .bot:has-text("472.50")'); assert await g.locator('#attach').is_hidden()
            await g.click('#photo'); await g.keyboard.press('Escape'); assert await g.locator('#attach').is_hidden()
            await g.click('#photo'); await g.click('#takePhoto'); await g.wait_for_selector('dialog [data-s]:not([disabled])'); await g.click('dialog [data-s]'); await g.wait_for_selector('dialog [data-r]:not([hidden])'); await g.wait_for_timeout(300); await g.screenshot(path='/tmp/c2.png')
            await g.click('dialog [data-r]'); await g.click('dialog [data-s]'); await g.wait_for_selector('dialog [data-r]:not([hidden])'); await g.click('dialog [data-s]'); await g.locator('#thread .bot:has-text("472.50")').nth(1).wait_for(); assert await g.evaluate("!document.querySelector('#dlg').open")
            await say('send my report', 'Total spent'); await g.wait_for_timeout(400); await g.screenshot(path='/tmp/u_pdf.png')
            async with c.expect_page() as np: await g.click('#thread .doc')
            await (await np.value).close(); pdf = await c.request.get('http://localhost:8137' + await g.get_attribute('#thread .doc', 'href')); assert pdf.status == 200 and (await pdf.body())[:5] == b'%PDF-'
            await say('move 500 from Food to Trip', 'Move'); await g.click('#thread button[data-a^="tok"]'); await g.wait_for_selector('#thread .bot:has-text("Moved")'); assert await g.locator('#thread .opts:has([data-a^="tok"]) button:not([disabled])').count() == 0
            await say('samosa 45', 'How did you pay?'); await g.wait_for_timeout(500); await g.screenshot(path='/tmp/y1.png'); await g.click('#thread .opts:last-child button'); await g.wait_for_timeout(500); await g.screenshot(path='/tmp/y2.png'); await g.click('.sheet [data-id^="pay:upi"]'); await g.wait_for_selector('#thread .bot:has-text("Paid by UPI")')
            await say("i paid 10k vihaan's school fees", 'is added to your family'); await g.wait_for_timeout(400); await g.screenshot(path='/tmp/k1.png'); await g.click('#thread .opts:last-child button'); await g.wait_for_timeout(500); await g.screenshot(path='/tmp/k3.png'); await g.click('.sheet [data-id^="pay:upi"]'); await g.wait_for_selector('#thread .opts:last-child button:has-text("See spending")'); await g.click('#thread .opts:last-child button:has-text("See spending")'); await g.wait_for_selector('#thread .bot:has-text("Total spent")'); await say('vihaan books 2000 upi', 'so far: ₹12,000'); await say('vihaan', '₹12,000'); await g.click('#thread .opts:last-child button:has-text("My family")'); await g.wait_for_selector('#thread .bot:has-text("Your family")'); await g.wait_for_timeout(500); await g.screenshot(path='/tmp/k2.png')
            await say('dashboard', 'private dashboard link')
            async with c.expect_page() as n: await g.click('#thread .opts a')
            d = await n.value; await d.wait_for_selector('.bw .br'); assert '#' not in d.url and 'more minutes' in await d.inner_text('#left')
            await d.click('[data-nb]'); await d.fill('#f-name', 'Gym'); await d.fill('#f-amt', '900'); await d.click('dialog .primary'); await d.wait_for_selector('.bw .br:has-text("Gym")')
            await d.click('[data-tr]'); await d.fill('#f-amt', '99999'); await d.click('dialog .primary'); await d.wait_for_selector('dialog .err:has-text("has only")'); await d.click('dialog [data-c]')
            await d.click('#toast button'); await d.wait_for_selector('.bw .br:has-text("Gym")', state='detached')
            await d.fill('#q', 'gulmohar'); await d.wait_for_timeout(100); assert await d.locator('#list .er').count() == 2; await d.fill('#q', '')
            await d.hover('.days button[data-k="' + await d.evaluate("[...document.querySelectorAll('.days button')].find(b => b._p.n).dataset.k") + '"]'); await d.wait_for_timeout(300); await d.mouse.move(*[v + 1 for v in await d.evaluate("(() => { const r = [...document.querySelectorAll('.days button')].find(b => b._p.n).getBoundingClientRect(); return [r.x + 2, r.y + 60]; })()")]); await d.wait_for_selector('.tip:has-text("entries")'); assert '₹' in await d.inner_text('.tip b'); await d.mouse.move(2, 2); await d.wait_for_selector('.tip', state='hidden')
            whole = await d.locator('#list .er').count(); await d.select_option('#fw', label='Vihaan'); await d.wait_for_selector('[data-day]:has-text("Vihaan")'); assert await d.locator('#list .er').count() == 2; await d.wait_for_timeout(900); assert await d.inner_text('[data-t]') == '₹12,000'
            await d.click('[data-by=how] .bk:has-text("UPI")'); await d.wait_for_selector('[data-day]:has-text("Vihaan, UPI")'); assert await d.input_value('#fp') == 'upi'; await d.hover('[data-by=how] .bk'); await d.wait_for_timeout(300); await d.hover('[data-by=how] .bk b'); await d.wait_for_selector('.tip:has-text("% of this spending")')
            async with d.expect_download() as dl: await d.click('[data-pdf=list]')
            assert 'Vihaan' in (await dl.value).suggested_filename; await d.click('[data-clear]'); assert await d.locator('#list .er').count() == whole and await d.locator('[data-clear]').is_hidden()
            async with d.expect_download() as dl: await d.click('[data-pdf=month]')
            f = await dl.value; assert f.suggested_filename.startswith('Hisaab-') and open(await f.path(), 'rb').read(5) == b'%PDF-'; await d.wait_for_selector('[data-pdf=month]:not([disabled]):has-text("Download")')
            await d.select_option('#fc', 'Food'); await d.wait_for_selector('[data-pdf=list]:has-text("Food")'); await d.screenshot(path='/tmp/dpdf.png', full_page=True)
            async with d.expect_download() as dl: await d.click('[data-pdf=list]')
            assert 'Food' in (await dl.value).suggested_filename; await d.select_option('#fc', ''); assert await d.locator('[data-pdf=list]').is_hidden()
            await d.set_viewport_size({'width': 390, 'height': 780}); await d.wait_for_timeout(900); await d.screenshot(path='/tmp/u4.png'); assert await d.evaluate('document.documentElement.scrollWidth <= innerWidth')
            await d.fill('#q', 'samosa'); await d.wait_for_selector('#list .er:has-text("UPI")'); await d.click('#list .er button'); await d.select_option('#f-pay', 'cash'); await d.screenshot(path='/tmp/y3.png'); await d.click('dialog .primary'); await d.wait_for_selector('#list .er:has-text("Cash")')
            await d.reload(); await d.wait_for_selector('.bw .br')
            o = await b.new_context(viewport={'width': 390, 'height': 780}); y = await o.new_page(); await y.goto('http://localhost:8137/'); await y.fill('#f-mail', 'kuldeep@example.com'); await y.screenshot(path='/tmp/otp3.png'); await y.click('#join .primary'); await y.wait_for_selector('#step2:not([hidden])'); await y.screenshot(path='/tmp/otp4.png')
            await y.fill('#f-otp', '123456'); await y.click('#join .primary'); await y.wait_for_selector('#thread .bot:has-text("private dashboard link")'); await y.fill('#text', 'log out'); await y.press('#text', 'Enter'); await y.click('dialog [data-c]'); assert await y.locator('#chat').is_visible(); await y.click('#logout'); await y.wait_for_timeout(300); await y.screenshot(path='/tmp/lo1.png'); await y.click('dialog .primary'); await y.wait_for_selector('#join-title:has-text("Sign in"):visible'); await y.click('#join-switch'); await y.screenshot(path='/tmp/otp5.png'); await o.close()
            x = await c.new_page(); await x.goto('http://localhost:8137/dashboard#not-a-real-link'); await x.wait_for_selector('h1:has-text("expired")')
            await say('transfer budget', 'which budget'); await g.click('#thread .opts:last-child button'); await g.wait_for_timeout(500); await g.screenshot(path='/tmp/w3.png'); await g.click('.sheet [data-id]'); await g.wait_for_selector('#thread .bot:has-text("to where")')
            await say('shoes 400', 'Create one?'); await g.click('#thread .opts:last-child button:has-text("No, choose")'); await g.wait_for_selector('#thread .opts:last-child button:has-text("Choose budget")'); assert await g.locator('#thread .opts:has-text("No, choose")').last.locator('button:not([disabled])').count() == 0
            await g.click('#thread .opts:last-child button'); await g.click('.sheet [data-id*="Shopping"]'); await g.wait_for_selector('#thread .bot:has-text("How much do you want to budget for Shopping")'); assert await g.locator('#thread .opts:has-text("Choose budget")').last.locator('button:not([disabled])').count() == 0; await g.wait_for_timeout(500); await g.screenshot(path='/tmp/lk.png'); await say('3000', '₹2,600 left')
            await g.reload(); await g.wait_for_selector('#thread .bot:has-text("472.50")')
            assert await g.locator('#thread .opts:has-text("No, choose")').last.locator('button:not([disabled])').count() == 0
            assert await g.locator('#bar button').count() == 1; await g.screenshot(path='/tmp/lo2.png')
            await b.close(); assert not errs, errs; print('UI checks passed')
    finally: srv.terminate()
asyncio.run(main())
