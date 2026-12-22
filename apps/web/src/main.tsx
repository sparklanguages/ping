import './design-round/fake-api';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { reportAppError, rootErrorOptions } from './lib/error-reporting';
import { initSentry } from './lib/sentry';
import '@fontsource-variable/figtree';
import './index.css';

initSentry();

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing #root element');
}

// Errors outside any route; the router reports its own (components/RouteError.tsx).
createRoot(root, rootErrorOptions(reportAppError)).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
