import { AEPS_PROVIDERS, type AepsProvider } from '../lib/services';

/** The admin's pick of a retailer's AEPS provider: PaySprint, Icchhamati or both. */
const AepsProviderPicker = ({ value, onChange, disabled }: {
    value: AepsProvider | null;
    onChange: (provider: AepsProvider) => void;
    disabled?: boolean;
}) => (
    <div className="inline-flex rounded-xl border bg-card p-1" role="radiogroup" aria-label="AEPS provider">
        {AEPS_PROVIDERS.map(({ key, label }) => (
            <button
                key={key}
                type="button"
                role="radio"
                aria-checked={value === key}
                disabled={disabled}
                onClick={() => value !== key && onChange(key)}
                className={`h-8 rounded-lg px-3 text-[13px] font-medium transition disabled:opacity-60 ${value === key ? 'btn-primary' : 'text-muted-foreground hover:text-foreground'}`}
            >
                {label}
            </button>
        ))}
    </div>
);

export default AepsProviderPicker;
