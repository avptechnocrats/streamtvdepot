"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { getTimezone } from "countries-and-timezones";
import { AsYouType, getCountries, getCountryCallingCode, getExampleNumber, parsePhoneNumberFromString, type CountryCode, type PhoneNumber } from "libphonenumber-js/max";
import examples from "libphonenumber-js/mobile/examples";

const names = new Intl.DisplayNames(["en"], { type: "region" });
const countries = getCountries().map(code => ({ code, name: names.of(code) ?? code, prefix: getCountryCallingCode(code) }))
    .sort((left, right) => left.name.localeCompare(right.name, "en"));

function defaultCountry(region?: string | null): CountryCode {
    const saved = countries.find(item => item.code === region?.toUpperCase());
    if (saved) return saved.code;
    if (typeof window === "undefined") return "US";

    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const regions = getTimezone(zone)?.countries ?? [];
    const locale = new Intl.Locale(navigator.language).maximize().region;
    const preferred = regions.find(code => code === locale) ?? regions[0] ?? locale;
    return countries.find(item => item.code === preferred)?.code ?? "US";
}

export function formatPhone(value: string) {
    return parsePhoneNumberFromString(value, { extract: false })?.formatInternational() ?? value;
}

function withoutCallingCode(phone: PhoneNumber) {
    return phone.formatInternational().slice(phone.countryCallingCode.length + 1).trim();
}

export function usePhoneField() {
    const [country, setCountry] = useState(() => defaultCountry());
    const [value, setValue] = useState("");
    const [touched, setTouched] = useState(false);
    const parsed = parsePhoneNumberFromString(value, { defaultCountry: country, extract: false });
    const number = parsed?.isValid() && !parsed.ext && parsed.countryCallingCode === getCountryCallingCode(country)
        && /^\+[1-9]\d{6,14}$/.test(parsed.number) ? parsed.number : "";
    const sample = getExampleNumber(country, examples);
    const example = sample && withoutCallingCode(sample);
    const error = `Enter a valid number for ${names.of(country)}${example ? `, for example ${example}` : ""}.`;

    function change(raw: string, selected = country) {
        if (raw.startsWith("+")) {
            const formatter = new AsYouType();
            formatter.input(raw);
            const prefix = formatter.getCallingCode();
            const detected = formatter.getCountry() ?? (prefix === "1" ? "US" : getCountries().find(code => getCountryCallingCode(code) === prefix));
            if (detected && prefix) {
                selected = detected;
                const international = parsePhoneNumberFromString(raw, { extract: false });
                if (international?.isValid() && !international.ext) raw = withoutCallingCode(international);
            }
        }
        setCountry(selected);
        setValue(raw);
        setTouched(false);
    }

    return {
        country, value, number, example, error, change,
        reset: (initial = "", region?: string | null) => change(initial, defaultCountry(region)),
        invalid: Boolean(touched && value.trim() && !number),
        validate() {
            setTouched(true);
            return Boolean(number);
        },
        blur() {
            if (number && parsed) setValue(withoutCallingCode(parsed));
            setTouched(true);
        },
    };
}

type PhoneFieldProps = {
    id: string;
    field: ReturnType<typeof usePhoneField>;
    disabled: boolean;
    required?: boolean;
    compact?: boolean;
};

export default function PhoneField({ id, field, disabled, required, compact }: PhoneFieldProps) {
    return <div>
        <div className={`flex items-center rounded-md border bg-background focus-within:ring-1 focus-within:ring-primary ${compact ? "h-10" : "h-12"} ${field.invalid ? "border-destructive" : "border-border"}`}>
            <div className="relative flex h-full shrink-0 items-center gap-1 border-r border-border px-2 text-sm">
                <span aria-hidden="true">{field.country} +{getCountryCallingCode(field.country)}</span>
                <ChevronDown size={14} aria-hidden="true" />
                <select aria-label="Country calling code" value={field.country} disabled={disabled}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    onChange={event => field.change(field.value, event.target.value as CountryCode)}>
                    {countries.map(({ code, name, prefix }) => <option key={code} value={code}>{name} (+{prefix})</option>)}
                </select>
            </div>
            <input id={id} type="tel" autoComplete="tel" dir="ltr" required={required} disabled={disabled}
                className="h-full min-w-0 flex-1 bg-transparent px-3 text-base outline-none placeholder:text-muted-foreground/65"
                placeholder={field.example ?? "Phone number"} value={field.value} maxLength={32}
                aria-invalid={field.invalid} aria-describedby={field.invalid ? `${id}-error` : undefined}
                onChange={event => field.change(event.target.value.trimStart())} onBlur={field.blur} />
        </div>
        {field.invalid && <p role="alert" id={`${id}-error`} className="mt-1 text-xs text-destructive">{field.error}</p>}
    </div>;
}