const { prepareHtml, splitMessageHistory, htmlToText } = await import(messenger.runtime.getURL('body-test.js'));
const assert = (test, label) => { if (!test) throw new Error(label); };
const sample = '<script>alert(1)</script><p onclick="bad()">New message</p><img src="https://example.invalid/tracker.png"><div class="gmail_quote">History</div><blockquote>Editorial quotation</blockquote><a href="javascript:bad()">Bad</a><img src="cid:bad%ZZ">';
const full = prepareHtml(sample, { allowRemote: false });
const folded = prepareHtml(sample, { allowRemote: false, hideQuotes: true });
assert(full.hasRemote && full.hasQuotes, 'remote images and history detection');
assert(!folded.srcdoc.includes('<script>') && !folded.srcdoc.includes('onclick=') && !folded.srcdoc.includes('javascript:'), 'unsafe content removed');
assert(full.srcdoc.includes('History') && !folded.srcdoc.includes('History'), 'history toggles');
assert(folded.srcdoc.includes('Editorial quotation'), 'ordinary quote preserved');
assert(folded.srcdoc.includes("img-src data:;"), 'remote content blocked by CSP');
assert(!folded.srcdoc.includes('cid:bad'), 'malformed CID handled');
assert(prepareHtml(sample, { allowRemote: true }).srcdoc.includes('img-src data: https: http:'), 'remote opt-in');
const separated = splitMessageHistory({ html: '<p>Current reply</p><div class="gmail_quote"><p>Original reply</p></div>' });
assert(separated.current.html.includes('Current reply') && !separated.current.html.includes('Original reply') && separated.history.html.includes('Original reply'), 'separate rich quoted history');
const outlook = splitMessageHistory({ html: '<p>Current reply</p><div id="divRplyFwdMsg">From: Ada</div><p>Outlook history</p>' });
assert(!outlook.current.html.includes('Outlook history') && outlook.history.html.includes('Outlook history'), 'Outlook history boundary');
const only = splitMessageHistory({ html: '<blockquote type="cite">Only quoted content</blockquote>' });
assert(!only.hasHistory && only.current.html.includes('Only quoted content'), 'quote-only body preserved');
const indexText=htmlToText('<script>Hidden script</script><style>Hidden style</style><p>Budget &amp; review</p><img id="index-image-check" src="https://example.invalid/tracker.png">');
assert(indexText.trim()==='Budget & review', 'HTML index extracts decoded readable text only');
assert(!document.querySelector('#index-image-check'), 'index template is never attached to the app document');
// Tracker blocking (Settings → Reading → Block email trackers): pictures still load, trackers don't.
const { stripTrackers, BLANK_GIF } = await import(messenger.runtime.getURL('trackers-test.js'));
const newsletter = '<style>.hero{background:url("https://northwind.us1.list-manage.com/track/open.php?u=9")}</style>'
  + '<p class="hero">Fall sale</p><img id="logo" src="https://news.northwind.example/logo.png" width="200" height="60">'
  + '<img id="pixel" src="https://news.northwind.example/o/abc.gif" width="1" height="1">'
  + '<img id="known" src="https://u1.ct.sendgrid.net/wf/open?upn=abc">'
  + '<img id="mobile" src="https://news.northwind.example/mobile.png" style="display:none;max-height:0">'
  + '<a id="shop" href="https://shop.northwind.example/p?utm_source=news&amp;id=4">Shop</a>';
const blocked = prepareHtml(newsletter, { allowRemote: true, blockTrackers: true });
const frame = new DOMParser().parseFromString(blocked.srcdoc, 'text/html');
assert(blocked.trackers.length === 3 && blocked.trackers.includes('Mailchimp') && blocked.trackers.includes('SendGrid') && blocked.trackers.includes('news.northwind.example'), 'trackers found: ' + JSON.stringify(blocked.trackers));
assert(frame.querySelector('#pixel').getAttribute('src') === BLANK_GIF && frame.querySelector('#known').getAttribute('src') === BLANK_GIF, 'tracking pictures blanked');
assert(frame.querySelector('#logo').getAttribute('src') === 'https://news.northwind.example/logo.png' && frame.querySelector('#mobile').getAttribute('src').includes('mobile.png'), 'ordinary and mobile pictures kept');
assert(!blocked.srcdoc.includes('list-manage.com'), 'tracking background removed');
assert(frame.querySelector('#shop').getAttribute('href') === 'https://shop.northwind.example/p?id=4', 'link tracking removed');
assert(frame.querySelector('meta[name=referrer]')?.getAttribute('content') === 'no-referrer', 'no referrer');
const off = prepareHtml(newsletter, { allowRemote: true });
assert(off.trackers.length === 0 && off.srcdoc.includes('/o/abc.gif') && off.srcdoc.includes('utm_source'), 'setting off leaves the email as sent');
const onlyPixel = prepareHtml('<p>Hi</p><img src="https://t.northwind.example/open/1.gif" width="1" height="1">', { allowRemote: false, blockTrackers: true });
assert(!onlyPixel.hasRemote && onlyPixel.trackers.length === 1, 'no "Load images" bar when the only remote picture is a tracker');
const quoted = stripTrackers('<p>Thanks</p><img src="https://r.superhuman.com/x.gif" width="1" height="1"><img src="https://news.northwind.example/logo.png"><a href="https://northwind.example/?fbclid=1">x</a>');
assert(!quoted.includes('superhuman') && quoted.includes('logo.png') && !quoted.includes('fbclid'), 'quoted trackers removed');
const ownLinks = stripTrackers('<a href="https://northwind.example/?utm_source=me">mine</a>', { links: false });
assert(ownLinks.includes('utm_source=me'), "a draft's own links kept");
return { checks: 22, result: 'passed' };
