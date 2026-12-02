import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { ConsoleProvider } from './lib/store.js';
import { useRoute } from './lib/router.js';
import { Shell } from './components/Shell.js';
import { EmptyState } from './components/ui.js';
import { PAGES } from './pages/index.js';

function App() {
  const route = useRoute();
  const Page = PAGES[route.path];
  return (
    <Shell path={route.path}>
      {Page ? (
        <Page params={route.params} />
      ) : (
        <EmptyState icon="alert" title="Page not found" action={<a className="btn" href="#/overview">Go to Command Centre</a>}>
          There is no console page at “{route.path}”.
        </EmptyState>
      )}
    </Shell>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ConsoleProvider>
        <App />
      </ConsoleProvider>
    </StrictMode>,
  );
}
