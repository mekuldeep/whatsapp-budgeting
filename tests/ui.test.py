"""Checks the screens in Chrome. Needs: pip install playwright. Run: npm run test:ui"""
import asyncio, os, subprocess
from playwright.async_api import async_playwright

async def main():
    srv = subprocess.Popen(['node', 'tests/stub-server.mjs'], env={**os.environ, 'PORT': '8137'}, stdout=subprocess.PIPE)
    srv.stdout.readline()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(channel='chrome', args=['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
            c = await b.new_context(viewport={'width': 1200, 'height': 780}, permissions=['microphone'])
            g = await c.new_page(); errs = []
            c.on('weberror', lambda e: errs.append(str(e.error)))
            g.on('console', lambda m: errs.append(m.text) if 'Content Security' in m.text else None)
            await g.goto('http://localhost:8137/'); await g.wait_for_selector('#join:not([hidden])')
            await g.screenshot(path='/tmp/u1.png')
            await g.fill('#f-num', '9000000000'); await g.fill('#f-code', 'wrong'); await g.click('#join .main'); await g.wait_for_selector('.err:has-text("not right")')
            await g.fill('#f-code', 'team-code-1'); await g.click('#join .main'); await g.wait_for_selector('#foot:not([hidden])')
            async def say(t, want):
                await g.fill('#text', t); await g.press('#text', 'Enter'); await g.wait_for_selector(f'#log .m:not(.me):has-text("{want}")')
            await say('Create a Food budget of 5000', 'Budget created'); await say('<img src=x onerror=alert(1)> 20', 'Noted')
            await g.click('#mic'); await g.wait_for_selector('#rec:not([hidden])'); await g.wait_for_timeout(1500); await g.click('#recok'); await g.wait_for_selector('#log .heard:has-text("auto 90")')
            await g.set_input_files('#file', '/tmp/u1.png'); await g.wait_for_selector('#log .m:has-text("472.50")')
            await say('dashboard', 'private dashboard link')
            async with c.expect_page() as n: await g.click('#log a.main')
            d = await n.value; await d.wait_for_selector('.bud'); assert '#' not in d.url
            await d.click('#nb'); await d.fill('#f-name', 'Trip'); await d.fill('#f-amt', '20000'); await d.check('#f-goal'); await d.click('dialog .main'); await d.wait_for_selector('.bud:has-text("Trip")')
            await d.click('#tr'); await d.fill('#f-amt', '99999'); await d.click('dialog .main'); await d.wait_for_selector('dialog .err:has-text("has only")')
            await d.fill('#f-amt', '1000'); await d.click('dialog .main'); await d.wait_for_selector('.bud:has-text("₹1,000 saved")')
            await d.click('#toast button'); await d.wait_for_selector('.bud:has-text("₹0 saved")')
            await d.fill('#q', 'gulmohar'); assert await d.locator('.ent').count() == 1; await d.fill('#q', '')
            await d.screenshot(path='/tmp/u3.png'); await d.set_viewport_size({'width': 390, 'height': 780}); await d.screenshot(path='/tmp/u4.png')
            assert await d.evaluate('document.documentElement.scrollWidth <= innerWidth')
            await d.reload(); await d.wait_for_selector('.bud')
            x = await c.new_page(); await x.goto('http://localhost:8137/dashboard#not-a-real-link'); await x.wait_for_selector('h1:has-text("expired")')
            await g.reload(); await g.wait_for_selector('#log .m:has-text("472.50")'); await g.screenshot(path='/tmp/u2.png')
            await g.click('#more'); await g.click('#wipe'); await g.wait_for_selector('#join:not([hidden])')
            await b.close(); assert not errs, errs; print('UI checks passed')
    finally: srv.terminate()
asyncio.run(main())
