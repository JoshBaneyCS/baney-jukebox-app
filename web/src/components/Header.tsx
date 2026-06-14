import { NavLink } from 'react-router-dom';
import { useApp } from '../lib/app-context';

export function Header() {
  const { config } = useApp();
  return (
    <header className="header">
      <div className="header-inner">
        <NavLink to="/" className="brand" aria-label="Home">
          <span className="stars">★</span>
          <span>
            Baney Family Jukebox
            <small>{config?.eventName ?? 'Request a song'}</small>
          </span>
        </NavLink>
        <div className="spacer" />
        <NavLink to="/queue" className="nav-link">
          Queue
        </NavLink>
        {config?.adminCapable && (
          <NavLink to="/admin" className="nav-link">
            Admin
          </NavLink>
        )}
      </div>
    </header>
  );
}
