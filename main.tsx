import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Link, Outlet } from 'react-router'
import Home from './app/page'
import Explore from './app/explore/page'
import Settings from './app/settings/page'
import Sandboxes from './app/sandboxes/page'
import Agent from './app/[address]/page'
import Session from './app/[address]/[sessionId]/page'
import Rem from './app/[address]/rem/page'
import AddressLayout from './app/[address]/layout'
import './app/globals.css'

// Vite previews and existing bookmarks must preserve the note fragment and query.
if (/^\/[^/]+\/wiki\/?$/.test(location.pathname)) {
  const url = new URL(location.href)
  url.pathname = url.pathname.replace(/\/wiki\/?$/, '/rem')
  history.replaceState(history.state, '', url)
}

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <Routes>
      <Route index element={<Home />} />
      <Route path="explore" element={<Explore />} />
      <Route path="settings" element={<Settings />} />
      <Route path="sandboxes" element={<Sandboxes />} />
      <Route path=":address" element={<AddressLayout><Outlet /></AddressLayout>}>
        <Route index element={<Agent />} />
        <Route path="rem" element={<Rem />} />
        <Route path=":sessionId" element={<Session />} />
      </Route>
      <Route path="*" element={<Link to="/">Back to chat</Link>} />
    </Routes>
  </BrowserRouter>
)
