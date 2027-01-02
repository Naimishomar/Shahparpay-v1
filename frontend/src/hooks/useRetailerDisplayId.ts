import { useEffect, useState } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { usesAepsProvider } from '../lib/services';

const API = import.meta.env.VITE_BACKEND_URL;
const UPDATED_EVENT = 'fingpay-onboarding-updated';

/** Prefer Fingpay's assigned merchant login ID for the retailer-facing label. */
export const useRetailerDisplayId = () => {
  const { user, token } = useAuth();
  const [fingpayMerchantId, setFingpayMerchantId] = useState('');
  const isFingpayRetailer = user?.role === 'retailer' && usesAepsProvider(user, 'fingpay');

  useEffect(() => {
    setFingpayMerchantId('');
    if (!isFingpayRetailer || !token) return;

    let active = true;
    const refresh = () => {
      axios.get(`${API}/api/aeps/fingpay/status`, {
        headers: { Authorization: `Bearer ${token}` },
      }).then((response) => {
        if (!active) return;
        const data = response.data?.data;
        setFingpayMerchantId(data?.step && data.step !== 'register' ? data.merchantLoginId || '' : '');
      }).catch(() => {
        if (active) setFingpayMerchantId('');
      });
    };

    refresh();
    window.addEventListener(UPDATED_EVENT, refresh);
    return () => {
      active = false;
      window.removeEventListener(UPDATED_EVENT, refresh);
    };
  }, [isFingpayRetailer, token, user?.id]);

  if (!isFingpayRetailer) return user?.retailerId || '';
  if (fingpayMerchantId) return fingpayMerchantId;
  // Do not flash a legacy RT code while the registered Fingpay SP ID loads.
  return /^SP\d{6}$/i.test(user?.retailerId || '') ? user?.retailerId || '' : '';
};
