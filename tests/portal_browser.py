"""Browser flow against the isolated Compose demo (not production)."""
import os
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={'width':1280,'height':900})
    errors=[]
    page.on('pageerror', lambda error: errors.append(str(error)))
    def login(username):
        page.goto('http://127.0.0.1:3000')
        page.get_by_label('Username', exact=True).fill(username)
        page.get_by_label('Password', exact=True).fill(os.environ['HMC_DEMO_PASSWORD'])
        page.get_by_role('button', name='Sign in', exact=True).click()
        expect(page.locator('#workspace')).to_be_visible()
    login('resident-a')
    page.get_by_label('What needs attention?').fill('Browser acceptance: leaking bathroom tap')
    page.get_by_role('button', name='Submit complaint').click()
    expect(page.locator('#message')).to_have_text('Complaint submitted.')
    title=page.locator('#detail-title').inner_text()
    complaint_id=title.split('#')[1].split(' ')[0]
    page.get_by_role('button', name='Sign out').click()
    expect(page.locator('#login-panel')).to_be_visible()
    login('north-warden')
    page.get_by_role('button', name=f'#{complaint_id} · Plumbing — Open', exact=True).click()
    page.get_by_label('Assign to', exact=True).select_option('4')
    page.get_by_label('Update note').fill('Plumber is on the way')
    page.get_by_role('button', name='Save update').click()
    expect(page.locator('#detail-status')).to_contain_text('In Progress')
    page.get_by_label('Action', exact=True).select_option('resolve')
    page.get_by_label('Update note').fill('Tap repaired and checked')
    page.get_by_role('button', name='Save update').click()
    expect(page.locator('#detail-status')).to_contain_text('Resolved')
    page.get_by_role('button', name='Sign out').click()
    expect(page.locator('#login-panel')).to_be_visible()
    login('resident-a')
    page.get_by_role('button', name=f'#{complaint_id} · Plumbing — Resolved', exact=True).click()
    page.get_by_label('Action', exact=True).select_option('close')
    page.get_by_label('Update note').fill('Confirmed fixed, thank you')
    page.get_by_role('button', name='Save update').click()
    expect(page.locator('#detail-status')).to_contain_text('Closed')
    expect(page.locator('#events li')).to_have_count(4)
    os.makedirs('/tmp/hmc-browser',exist_ok=True)
    page.screenshot(path='/tmp/hmc-browser/complaint-desktop.png',full_page=True)
    page.set_viewport_size({'width':390,'height':844})
    page.screenshot(path='/tmp/hmc-browser/complaint-mobile.png',full_page=True)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Mobile horizontal overflow'
    assert not errors, errors
    browser.close()
