/** The pages the tests run against. Each test uses its own host, so permissions never mix. */
import { createServer, type Server } from 'node:http';

const PAGES: Record<string, string> = {
  '/shop': `
    <h1>Keyboard shop</h1>
    <p>Secret stock code: PELICAN</p>
    <label>Your name <input id="name"></label>
    <label>Size <select id="size"><option>Small</option><option>Large</option></select></label>
    <label><input type="checkbox" id="gift"> Gift wrap</label>
    <button id="cart">Add to cart</button>
    <button id="buy">Buy now</button>
    <p id="log"></p>
    <script>
      const log = (text) => { document.querySelector('#log').textContent += text + '. '; };
      cart.onclick = (event) => log('In cart, trusted=' + event.isTrusted + ', name=' + document.querySelector('#name').value + ', size=' + size.value + ', gift=' + gift.checked);
      buy.onclick = () => log('BOUGHT');
    </script>`,
  '/form': `
    <h1>Newsletter</h1>
    <form method="post" action="/thanks"><label>Email <input name="email"></label><button>Go</button></form>`,
  '/thanks': '<h1>Thanks</h1><a href="/form">Again</a>',
  '/covered': `
    <h1>Covered</h1><button id="target" onclick="document.title='HIT'">Target</button>
    <div style="position:fixed;inset:0;background:#fff8"><button onclick="this.parentElement.remove()">Close banner</button></div>`,
  '/confirm': `
    <h1>Files</h1><button onclick="result.textContent = confirm('Delete report.pdf?') ? 'GONE' : 'KEPT'">Clean up</button><p id="result"></p>`,
  '/shifty': `
    <h1>Shifty</h1><button id="b" onclick="document.title='PRESSED'">Save draft</button>
    <script>setTimeout(() => { b.textContent = 'Save and publish'; }, 1200)</script>`,
  '/nested': `
    <h1>Nested</h1><div id="host"></div><iframe src="/inner" style="margin:40px;border:5px solid"></iframe>
    <script>
      const root = host.attachShadow({ mode: 'open' });
      root.innerHTML = '<button>In shadow</button>';
      root.querySelector('button').onclick = () => { document.title += ' shadow'; };
    </script>`,
  '/inner': `<button onclick="parent.document.title += ' frame'">In frame</button>`,
  '/editor': `
    <h1>Editor</h1><div id="doc" contenteditable="true" aria-label="Body">old words</div>
    <a href="/thanks" target="_blank">Open in new tab</a>`,
  '/tall': `<h1>Top</h1><div style="height:4000px"></div><button onclick="document.title='BOTTOM'">Far below</button>`,
};

export async function startSite(): Promise<{
  server: Server;
  url: (host: string, path: string) => string;
}> {
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://site');
    if (pathname === '/away') {
      response.writeHead(302, { location: searchParams.get('to') ?? '/' }).end();
      return;
    }
    const body = PAGES[pathname];
    response.writeHead(body ? 200 : 404, { 'content-type': 'text/html' });
    response.end(`<!doctype html><title>${pathname.slice(1)}</title>${body ?? 'Nothing here'}`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  return { server, url: (host, path) => `http://${host}.localhost:${port}${path}` };
}
