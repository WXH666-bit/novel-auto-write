import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App'
import './styles.css'
import './studio.css'
import './desk.css'
import './settings.css'
import './writing.css'
import './first-page.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: false, refetchOnWindowFocus: false },
    mutations: { retry: false },
  },
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <React.Suspense fallback={<p role="status" style={{ padding: 32 }}>正在打开写作室…</p>}>
        <App />
      </React.Suspense>
    </QueryClientProvider>
  </React.StrictMode>,
)
