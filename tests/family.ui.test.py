"""Two people on two phones: invite, share, pay back. Part of npm run test:ui"""
import asyncio, os, subprocess
from playwright.async_api import async_playwright
async def main():
    srv = subprocess.Popen(['node','tests/stub-server.mjs'], env={**os.environ,'PORT':'8137'}, stdout=subprocess.PIPE); srv.stdout.readline()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(channel='chrome', args=['--no-sandbox']); errs=[]
            async def person(n, url='http://localhost:8137/', name='Rahul'):
                c = await b.new_context(viewport={'width':390,'height':780}, device_scale_factor=2); g = await c.new_page(); c.on('weberror', lambda e: errs.append(str(e.error)))
                await g.goto(url); await g.wait_for_selector('#join:not([hidden])')
                if '#join=' in url: assert await g.locator('#f-num').is_visible() and '#' not in g.url; await g.screenshot(path='/tmp/fam_join.png')
                else: await g.click('#join-switch')
                await g.fill('#f-num', n); await g.fill('#f-name1', name); await g.fill('#f-mail', n + '@example.com'); await g.click('#join .primary'); await g.wait_for_selector('#step2:not([hidden])'); await g.fill('#f-otp','123456'); await g.click('#join .primary'); await g.wait_for_selector('.starters, #thread .bot'); return g
            async def say(g,t,want): await g.fill('#text',t); await g.press('#text','Enter'); await g.wait_for_selector(f'#thread .bot:has-text("{want}")')
            async def tap(g,t,want): await g.locator(f'#thread button:not([disabled]):has-text("{t}")').last.click(); await g.wait_for_selector(f'#thread .bot:has-text("{want}")')
            a = await person('9812345678'); r = await person('9856476548', name='Amit')
            await a.screenshot(path='/tmp/fam0.png')
            await say(a,'create a Food budget of 5000','Budget created'); await say(a,'dinner 800 upi','800'); await tap(a,'Split','Type their email'); await say(a,'9856476548@example.com','How much'); await tap(a,'Half','not connected yet'); await a.wait_for_timeout(400); await a.screenshot(path='/tmp/sp1.png'); await tap(a,'Send request','Request sent')
            await r.wait_for_selector('#thread .bot:has-text("wants to split a bill")', timeout=9000); await r.wait_for_timeout(400); await r.screenshot(path='/tmp/sp2.png'); await tap(r,'Accept','now connected'); await r.wait_for_selector('#thread .bot:has-text("shared an expense")', timeout=9000)
            await a.wait_for_selector('#thread .bot:has-text("accepted")', timeout=9000)
            await say(a,'lunch 600 upi','600'); await tap(a,'Split','Choose someone'); await say(a,'priya@example.com','How much'); await tap(a,'Half','not on Hisaab yet'); await tap(a,'Get invite link','Share this link'); await a.wait_for_timeout(400); await a.screenshot(path='/tmp/sp3.png')
            link = (await a.locator('.copy').inner_text()).split()[0]; assert link.startswith('http://localhost:8137/#join='); assert 'wa.me' in await a.get_attribute('#thread .opts a', 'href')
            v = await person('9700000001', link, 'Priya'); await v.wait_for_selector('#thread .bot:has-text("wants to split a bill")', timeout=9000); await v.wait_for_timeout(400); await v.screenshot(path='/tmp/sp4.png'); await tap(v,'Accept','now connected'); await v.wait_for_selector('#thread .bot:has-text("shared an expense")', timeout=9000)
            await a.wait_for_selector('#thread .bot:has-text("Priya")', timeout=9000); await a.wait_for_timeout(500); await a.screenshot(path='/tmp/sp5.png'); await a.reload(); await a.wait_for_selector('.copy')
            await say(a,'electricity bill 5000 upi','5,000'); await say(a,'send 50 percent to amit','Send this to'); await tap(a,'Add a message','message'); await say(a,'Please pay by Friday','Please pay by Friday'); await a.wait_for_timeout(500); await a.screenshot(path='/tmp/fam1.png'); await tap(a,'Yes, send','owes you')
            await r.wait_for_selector('#thread .bot:has-text("electricity bill")', timeout=9000); await r.wait_for_timeout(700); await a.wait_for_timeout(300); await a.screenshot(path='/tmp/fam2.png'); await r.screenshot(path='/tmp/fam3.png')
            await r.reload(); await r.wait_for_selector('#thread .bot:has-text("shared an expense")'); await r.wait_for_timeout(6500); assert await r.locator('#thread .bot:has-text("shared an expense")').count()==2
            await say(r,'i paid rahul back','2,900'); await a.wait_for_selector('#thread .bot:has-text("paid you back")', timeout=9000); await tap(a,'Yes, received',''); await r.wait_for_selector('#thread .bot:has-text("confirmed")', timeout=9000); await a.wait_for_timeout(500); await a.screenshot(path='/tmp/fam4.png')
            assert not errs, errs; print('Family screens passed')
    finally: srv.kill()
asyncio.run(main())
