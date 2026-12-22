import { useState, useEffect } from 'react';

export function useVpnStatus() {
  const [vpn, setVpn] = useState({ connected: null, server: null, loading: true });

  useEffect(() => {
    let mounted = true;

    const check = async () => {
      try {
        const res = await fetch('/api/vpn');
        const data = await res.json();
        if (mounted) setVpn({ ...data, loading: false });
      } catch {
        if (mounted) setVpn({ connected: false, server: null, loading: false });
      }
    };

    check();
    const interval = setInterval(check, 15_000); // poll every 15s
    return () => { mounted = false; clearInterval(interval); };
  }, []);

  return vpn;
}
