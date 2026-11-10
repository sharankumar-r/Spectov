import React from 'react';
import ReactDOM from 'react-dom/client';

export function App() {
  return (
    <div style={{ padding: '2rem', fontFamily: 'sans-serif' }}>
      <h1>CareNow Healthcare Clinic</h1>
      <p>Phase 1 Verification Test Harness Ready</p>
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(<App />);
}
