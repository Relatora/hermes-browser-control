import { render } from 'preact';
import { App } from './app.tsx';

// `?tab=123` opens the panel as an ordinary page that works on that tab.
const tab = Number(new URLSearchParams(location.search).get('tab'));
render(<App fixedTab={tab || undefined} />, document.body);
