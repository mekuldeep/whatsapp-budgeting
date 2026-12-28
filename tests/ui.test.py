import asyncio,sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        c=await b.new_context(viewport={'width':1200,'height':780}); pg=await c.new_page()
        errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        # stand-in for the AI, returning fixed answers
        await pg.add_init_script("""window.claude={use:async n=>n==='sample'?{limits:async()=>({images:{}}),json:async(p,o)=>o.images?{intent:'bill',shop:'Cafe Gulmohar',amount:472.5,cat:'Food'}:{intent:'expense',lang:'en',items:[{item:'Momos',amount:80,cat:'Food'}]}}:null}""")
        await pg.goto('http://localhost:8123/index.html'); await pg.wait_for_timeout(700)
        await pg.screenshot(path='/tmp/a.png')
        async def s(t): 
            await pg.fill('#text',t); await pg.press('#text','Enter'); await pg.wait_for_timeout(250)
        for t in ['coffee 120','chai pe 50 rupaye kharch hue','month end summary']: await s(t)
        await pg.click('#log .acts button:has-text("Transfer budget"):not([disabled])'); await pg.wait_for_timeout(200)
        await pg.click('#log .rows button:not([disabled]):has-text("Food")'); await pg.wait_for_timeout(200)
        await pg.click('#log .rows button:not([disabled]):has-text("Trip")'); await pg.wait_for_timeout(200)
        await pg.click('#log .acts button:not([disabled]):has-text("Half")'); await pg.wait_for_timeout(200)
        await pg.click('#log .acts button:not([disabled]):has-text("Confirm")'); await pg.wait_for_timeout(200)
        await pg.click('#tries [data-x="Send a sample bill"]'); await pg.wait_for_timeout(900)
        await s('woh jo momos wale ko diye the kal raat ko unka hisaab rakh lena bhai 80 the')
        await s('dashboard'); await pg.click('#log [data-l]'); await pg.wait_for_timeout(300)
        await pg.screenshot(path='/tmp/b.png')
        await pg.click('#nb'); await pg.fill('#f-name','Gym'); await pg.fill('#f-amt','900'); await pg.click('dialog .main'); await pg.wait_for_timeout(200)
        assert await pg.locator('.bud:has-text("Gym")').count()==1
        await pg.click('#toast button'); assert await pg.locator('.bud:has-text("Gym")').count()==0
        await pg.click('#tr'); await pg.fill('#f-amt','999999'); await pg.click('dialog .main'); print(await pg.inner_text('dialog .err')); await pg.click('dialog [data-c]')
        await pg.fill('#q','gulmohar'); print(await pg.inner_text('#list'))
        await pg.reload(); await pg.wait_for_timeout(500); assert 'Gulmohar' in await pg.inner_text('#log')
        await pg.set_viewport_size({'width':390,'height':780}); await pg.screenshot(path='/tmp/c.png')
        await pg.click('#log [data-l]'); await pg.emulate_media(color_scheme='dark'); await pg.wait_for_timeout(300); await pg.screenshot(path='/tmp/d.png')
        print('overflow',await pg.evaluate("document.querySelector('#side').scrollWidth-document.querySelector('#side').clientWidth"))
        await pg.click('#back'); await pg.click('#more'); await pg.fill('#f-num','9000000000'); await pg.click('dialog .main'); await s('hey create a new fund called coffee'); await s('1000'); print(await pg.inner_text('#log')); print('errors',errs)
        await b.close()
asyncio.run(main())
