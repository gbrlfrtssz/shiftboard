import asyncio, os
from playwright.async_api import async_playwright
import re
_h=open('dist/index.html').read()
_h=re.sub(r'var API_URL = "[^"]*";','var API_URL = "";',_h)  # demo mode: never touch the live sheet
open('/tmp/sb_test.html','w').write(_h)
URL='file:///tmp/sb_test.html'
errs=[]
async def login(p,name,eid):
    await p.fill('#lname',name); await p.fill('#lid',eid); await p.click('#loginBtn')
    await p.wait_for_selector('.cal',timeout=8000)
async def logout(p):
    await p.evaluate("localStorage.removeItem('shiftboard_me')"); await p.reload(); await p.wait_for_selector('#loginForm')
async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        p=await b.new_page(viewport={'width':390,'height':844},device_scale_factor=2)
        p.on('console',lambda m: errs.append(m.text) if m.type=='error' else None)
        p.on('pageerror',lambda e: errs.append(str(e)))
        await p.goto(URL); await p.wait_for_selector('#loginForm')
        await p.screenshot(path='shots/01-login.png')
        await login(p,'Ana Silva','A100')
        # create giveaway
        await p.click('.fab'); await p.click('[data-t="giveaway"]')
        await p.fill('#c_date','2026-12-30'); await p.fill('#c_start','17:30'); 
        await p.click('[data-pp="c"][data-p="Dinner"]')
        await p.screenshot(path='shots/02-create.png')
        await p.click('#cbtn'); await p.wait_for_selector('.bigtime')
        await p.click('[data-act="close"]')
        # create swap with preference
        await p.click('.fab'); await p.click('[data-t="swap"]')
        await p.fill('#c_date','2026-12-31'); await p.fill('#c_start','06:30'); 
        await p.check('#cpref'); await p.fill('#p_date','2027-01-01'); await p.click('[data-pp="p"][data-p="Dinner"]')
        await p.click('#cbtn'); await p.wait_for_selector('.bigtime'); await p.click('[data-act="close"]')
        # pick up request, any time
        await p.click('.fab'); await p.click('[data-t="pickup"]')
        await p.fill('#c_date','2027-01-03')
        await p.screenshot(path='shots/02b-pickup-create.png')
        await p.click('#cbtn'); await p.wait_for_selector('.bigtime'); await p.screenshot(path='shots/02c-pickup-detail.png')
        await p.click('[data-act="close"]')
        # duplicate warning
        await p.click('.fab'); await p.click('[data-t="giveaway"]')
        await p.fill('#c_date','2026-12-30'); await p.fill('#c_start','17:30'); 
        await p.click('#cbtn'); await p.wait_for_selector('text=Continue Anyway'); await p.screenshot(path='shots/03-conflict.png')
        await p.click('text=Go Back'); await p.click('[data-act="close"]')
        await logout(p); await login(p,'Ben Lee','B200')
        await p.screenshot(path='shots/04-dash-ben.png',full_page=True)
        # Offers tab must open on the calendar even after using List
        await p.click('.tabbar [data-view="offers"]'); await p.click('[data-m="list"]'); await p.click('.tabbar [data-view="activity"]')
        await p.click('.tabbar [data-view="offers"]'); assert await p.locator('.cal').count()==1
        await p.click('.tabbar [data-view="offers"]'); await p.wait_for_selector('.cal')
        await p.screenshot(path='shots/05-calendar.png',full_page=True)
        await p.click('.day.has >> nth=0'); await p.click('#modals .docket >> nth=0')
        await p.wait_for_selector('[data-act="interest"]'); await p.screenshot(path='shots/06-detail.png',full_page=False)
        await p.click('[data-act="interest"]'); await p.wait_for_selector('text=on the interested list')
        await p.keyboard.press('Escape'); await p.keyboard.press('Escape')
        # propose swap (alternative)
        await p.click('.tabbar [data-view="offers"]'); await p.click('[data-m="list"]'); await p.click('.docket.swap')
        await p.click('[data-act="propose"]')
        await p.fill('#c_date','2027-01-02'); await p.fill('#c_start','11:00'); 
        await p.screenshot(path='shots/07-propose.png')
        await p.click('#pbtn'); await p.wait_for_selector('text=Your proposals')
        await p.click('[data-act="close"]')
        # offer my shift on Ana's pick up request
        await p.click('.tabbar [data-view="offers"]'); await p.click('[data-m="list"]'); await p.click('.docket.pickup')
        await p.wait_for_selector('text=Offer My Shift'); await p.click('[data-act="propose"]')
        await p.fill('#c_start','06:30'); 
        await p.screenshot(path='shots/07b-offer-my-shift.png')
        await p.click('#pbtn'); await p.wait_for_selector('text=Shifts you offered')
        await p.click('[data-act="close"]')
        await logout(p); await login(p,'Ana Silva','A100')
        await p.click('.tabbar [data-view="activity"]'); await p.screenshot(path='shots/08-dash-ana.png',full_page=True)
        await p.click('.tabbar [data-view="notifications"]'); await p.screenshot(path='shots/09-notes.png',full_page=True)
        await p.click('.tabbar [data-view="activity"]'); await p.click('.li >> nth=0')
        await p.wait_for_selector('[data-act="select"]'); await p.screenshot(path='shots/10-cands.png',full_page=False)
        await p.click('[data-act="select"] >> nth=0'); await p.wait_for_selector('#cfm'); await p.screenshot(path='shots/11-selconfirm.png')
        await p.click('#cfm'); await p.wait_for_selector('.sms'); await p.wait_for_timeout(500)
        await p.screenshot(path='shots/12-sms.png')
        txt=await p.inner_text('#modals'); print(txt[:1500])
        # mark not completed then reopen
        await p.click('[data-act="close"]'); await p.wait_for_selector('[data-act="notComplete"]')
        await p.click('[data-act="notComplete"]'); await p.click('#cfm'); await p.wait_for_selector('text=Reopened after Not Completed')
        await p.click('summary'); await p.screenshot(path='shots/13-reopened.png',full_page=False)
        await p.click('[data-act="close"]')
        await p.click('.tabbar [data-view="activity"]'); await p.click('text=Choose from 1 shift offered')
        await p.wait_for_selector('text=Shifts offered to you'); await p.screenshot(path='shots/16-pickup-cands.png')
        await p.click('[data-act="select"]'); await p.click('#cfm'); await p.wait_for_selector('.sms'); await p.wait_for_timeout(400)
        await p.screenshot(path='shots/17-pickup-sms.png')
        print(await p.inner_text('#modals'))
        # empty day -> new offer for that day; non-empty day -> list + New offer button
        for _ in range(4): await p.keyboard.press('Escape')
        await p.click('.tabbar [data-view="offers"]')
        await p.click('[data-d="2026-12-29"]'); await p.wait_for_selector('text=What would you like to post for')
        await p.click('[data-t="giveaway"]'); assert await p.input_value('#c_date')=='2026-12-29'
        await p.keyboard.press('Escape')
        await p.click('[data-d="2026-12-30"]'); await p.wait_for_selector('[data-act="createOn"]')
        await p.screenshot(path='shots/18-day-list.png')
        await p.keyboard.press('Escape')
        # clear notifications
        await p.click('.tabbar [data-view="notifications"]'); await p.click('[data-act="clearNotes"]'); await p.click('#cfm')
        await p.wait_for_selector('text=No notifications yet')
        # account menu
        await p.click('.top .avatar'); await p.wait_for_selector('text=Employee ID A100'); await p.screenshot(path='shots/19-account.png')
        await p.keyboard.press('Escape')
        # desktop
        for _ in range(4): await p.keyboard.press('Escape')
        await p.set_viewport_size({'width':1360,'height':860})
        await p.click('.side [data-view="offers"]'); await p.wait_for_timeout(300); await p.screenshot(path='shots/14-desk-cal.png')
        await p.click('.side [data-view="activity"]'); await p.wait_for_timeout(300); await p.screenshot(path='shots/15-desk-dash.png')
        await b.close()
asyncio.run(main())
print('ERRORS:',errs)
