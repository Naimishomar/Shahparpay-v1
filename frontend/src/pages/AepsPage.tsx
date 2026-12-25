import { useAuth } from '../context/AuthContext';
import { usesAepsProvider } from '../lib/services';
import AEPS from './AEPS';
import IcchhamatiAEPS from './IcchhamatiAEPS';

/** AEPS on the one provider the admin put the retailer on. */
const AepsPage = () => {
    const { user } = useAuth();
    return usesAepsProvider(user, 'paysprint') || usesAepsProvider(user, 'fingpay')
        ? <AEPS />
        : <IcchhamatiAEPS />;
};

export default AepsPage;
