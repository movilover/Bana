import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

/** Returns to Home when an upload moves to the background. */
export function HomeOnUpload() {
  const navigate = useNavigate();
  useEffect(() => {
    const go = () => navigate('/discover');
    window.addEventListener('bana:upload-started', go);
    return () => window.removeEventListener('bana:upload-started', go);
  }, [navigate]);
  return null;
}
