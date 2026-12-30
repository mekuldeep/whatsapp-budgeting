"""Two people on two phones: invite, share, pay back. Part of npm run test:ui"""
import asyncio, os, subprocess
from playwright.async_api import async_playwright
async def main():
    srv = subprocess.Popen(['node','tests/stub-server.mjs'], env={**os.environ,'PORT':'8137'}, stdout=subprocess.PIPE); srv.stdout.readline()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(channel='chrome', args=['--no-sandbox']); errs=[]
            async def person(n):
                c = await b.new_context(viewport={'width':390,'height':780}, device_scale_factor=2); g = await c.new_page(); c.on('weberror', lambda e: errs.append(str(e.error)))
                await g.goto('http://localhost:8137/'); await g.fill('#f-num', n); await g.fill('#f-code','team-code-1'); await g.click('#join .primary'); await g.wait_for_selector('#pin2Box:not([hidden])'); await g.fill('#f-pin','7391'); await g.fill('#f-pin2','7391'); await g.click('#join .primary'); await g.wait_for_selector('.starters'); return g
            async def say(g,t,want): await g.fill('#text',t); await g.press('#text','Enter'); await g.wait_for_selector(f'#thread .bot:has-text("{want}")')
            async def tap(g,t,want): await g.locator(f'#thread button:not([disabled]):has-text("{t}")').last.click(); await g.wait_for_selector(f'#thread .bot:has-text("{want}")')
            a = await person('9812345678'); r = await person('9856476548')
            await a.screenshot(path='/tmp/fam0.png')
            await say(a,'add my brother 9856476548 in this chat','What is your name'); await say(a,'Rahul','Invite'); await tap(a,'Send invite','Invite sent')
            await r.wait_for_selector('#thread .bot:has-text("wants to add you")', timeout=9000); await tap(r,'Accept','')
            await a.wait_for_selector('#thread .bot:has-text("accepted")', timeout=9000)
            await say(a,'electricity bill 5000 upi','5,000'); await say(a,'send 50 percent to bhai','Send this to'); await tap(a,'Add a message','message'); await say(a,'Please pay by Friday','Please pay by Friday'); await a.wait_for_timeout(500); await a.screenshot(path='/tmp/fam1.png'); await tap(a,'Yes, send','owes you')
            await r.wait_for_selector('#thread .bot:has-text("shared an expense")', timeout=9000); await r.wait_for_timeout(700); await a.wait_for_timeout(300); await a.screenshot(path='/tmp/fam2.png'); await r.screenshot(path='/tmp/fam3.png')
            await r.reload(); await r.wait_for_selector('#thread .bot:has-text("shared an expense")'); await r.wait_for_timeout(6500); assert await r.locator('#thread .bot:has-text("shared an expense")').count()==1
            await say(r,'i paid rahul back','2,500'); await a.wait_for_selector('#thread .bot:has-text("paid you back")', timeout=9000); await tap(a,'Yes, received',''); await r.wait_for_selector('#thread .bot:has-text("confirmed")', timeout=9000); await a.wait_for_timeout(500); await a.screenshot(path='/tmp/fam4.png')
            assert not errs, errs; print('Family screens passed')
    finally: srv.kill()
asyncio.run(main())
