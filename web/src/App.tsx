import { ReactFlowProvider } from '@xyflow/react';
import { useCallback, useEffect, useState } from 'react';

import * as api from './api/client';
import { AuthScreen } from './AuthScreen';
import { Canvas } from './canvas/Canvas';

type State =
  | { name: 'loading' }
  | { name: 'failed'; message: string }
  | { name: 'loggedOut'; notice?: string }
  | { name: 'loggedIn'; user: api.User };

export function App() {
  const [state, setState] = useState<State>({ name: 'loading' });

  const checkSession = useCallback(async () => {
    setState({ name: 'loading' });
    try {
      setState({ name: 'loggedIn', user: await api.getMe() });
    } catch (error) {
      if (error instanceof api.ApiError && error.status === 401) setState({ name: 'loggedOut' });
      else setState({ name: 'failed', message: (error as Error).message });
    }
  }, []);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  const endSession = useCallback((notice?: string) => setState({ name: 'loggedOut', notice }), []);

  switch (state.name) {
    case 'loading':
      return <p className="screen">Loading…</p>;
    case 'failed':
      return (
        <div className="screen" role="alert">
          <p>Orbit could not start: {state.message}.</p>
          <button className="primary" onClick={() => void checkSession()}>
            Try again
          </button>
        </div>
      );
    case 'loggedOut':
      return <AuthScreen notice={state.notice} onLogin={(user) => setState({ name: 'loggedIn', user })} />;
    case 'loggedIn':
      return (
        <ReactFlowProvider>
          <Canvas user={state.user} onSessionEnd={endSession} />
        </ReactFlowProvider>
      );
  }
}
