"use client";

import React from "react";
import {
  DEFAULT_BARANGAY,
  DEFAULT_CITY,
  matchStreetOption,
  STREET_OPTIONS,
  STREET_OTHER,
  STREET_OUTSIDE,
  type AddressErrors,
  type AddressFormState,
} from "@/lib/address";

interface AddressFieldsProps {
  idPrefix: string;
  legend: string;
  houseLabel?: string;
  value: AddressFormState;
  onChange: (next: AddressFormState) => void;
  /** Errors to show. Pass an empty object until the form has been submitted. */
  errors?: AddressErrors;
  disabled?: boolean;
  required?: boolean;
  /** Gold left border while OCR-extracted values await verification. */
  ocrHighlight?: "true";
}

const INPUT_CLASS =
  "w-full h-10 px-3 bg-white disabled:bg-brand-gray border border-brand-rule focus:border-brand-royal text-sm";
const READONLY_CLASS =
  "w-full h-10 px-3 bg-brand-gray border border-brand-rule text-sm text-brand-muted";
const LABEL_CLASS = "block text-[11px] font-bold uppercase tracking-wider text-brand-muted mb-1";

function Err({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-xs font-semibold text-[#DC2626]">
      {message}
    </p>
  );
}

/**
 * Structured, controlled address: searchable street / area list, free-text house / unit,
 * and barangay + city (read-only for Malamig, editable for "Outside Barangay Malamig").
 */
export function AddressFields({
  idPrefix,
  legend,
  houseLabel = "House / Unit / Building",
  value,
  onChange,
  errors = {},
  disabled = false,
  required = false,
  ocrHighlight,
}: AddressFieldsProps) {
  const matched = matchStreetOption(value.street);
  const isOutside = matched === STREET_OUTSIDE;
  const isOther = matched === STREET_OTHER;

  const handleStreet = (text: string) => {
    onChange({ ...value, street: matchStreetOption(text) ?? text });
  };

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3 border-0 p-0 m-0">
      <legend className="block text-xs font-bold text-brand-navy mb-1.5 p-0">
        {legend}
        {required && <span className="text-[#DC2626]"> *</span>}
      </legend>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${idPrefix}-street`} className={LABEL_CLASS}>
            Street / Area
          </label>
          <input
            id={`${idPrefix}-street`}
            type="text"
            list={`${idPrefix}-streets`}
            autoComplete="off"
            value={value.street}
            onChange={(e) => handleStreet(e.target.value)}
            placeholder="Type to search, then pick from the list"
            aria-invalid={errors.street ? true : undefined}
            aria-describedby={errors.street ? `${idPrefix}-street-err` : undefined}
            data-ocr={ocrHighlight}
            className={INPUT_CLASS}
          />
          <datalist id={`${idPrefix}-streets`}>
            {STREET_OPTIONS.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
          <Err id={`${idPrefix}-street-err`} message={errors.street} />
        </div>

        <div>
          <label htmlFor={`${idPrefix}-house`} className={LABEL_CLASS}>
            {houseLabel}
            {!isOutside && <span className="text-[#DC2626]"> *</span>}
          </label>
          <input
            id={`${idPrefix}-house`}
            type="text"
            value={value.houseUnit}
            onChange={(e) => onChange({ ...value, houseUnit: e.target.value })}
            placeholder={isOutside ? "Optional" : "e.g., Unit 1408 Tower 1"}
            aria-invalid={errors.houseUnit ? true : undefined}
            aria-describedby={errors.houseUnit ? `${idPrefix}-house-err` : undefined}
            data-ocr={ocrHighlight}
            className={INPUT_CLASS}
          />
          <Err id={`${idPrefix}-house-err`} message={errors.houseUnit} />
        </div>

        {isOther && (
          <div className="sm:col-span-2">
            <label htmlFor={`${idPrefix}-other`} className={LABEL_CLASS}>
              Street name (specify) <span className="text-[#DC2626]">*</span>
            </label>
            <input
              id={`${idPrefix}-other`}
              type="text"
              value={value.otherStreet}
              onChange={(e) => onChange({ ...value, otherStreet: e.target.value })}
              placeholder="Street name as written on the form"
              aria-invalid={errors.otherStreet ? true : undefined}
              aria-describedby={errors.otherStreet ? `${idPrefix}-other-err` : undefined}
              data-ocr={ocrHighlight}
              className={INPUT_CLASS}
            />
            <Err id={`${idPrefix}-other-err`} message={errors.otherStreet} />
            <p className="mt-1 text-[11px] font-semibold text-[#92400E]">
              A street outside the list marks this record &quot;Address needs review&quot;.
            </p>
          </div>
        )}

        <div>
          <label htmlFor={`${idPrefix}-brgy`} className={LABEL_CLASS}>
            Barangay
            {isOutside && <span className="text-[#DC2626]"> *</span>}
          </label>
          {isOutside ? (
            <input
              id={`${idPrefix}-brgy`}
              type="text"
              value={value.outsideBarangay}
              onChange={(e) => onChange({ ...value, outsideBarangay: e.target.value })}
              placeholder="e.g., Brgy. Highway Hills"
              aria-invalid={errors.barangay ? true : undefined}
              className={INPUT_CLASS}
            />
          ) : (
            <input
              id={`${idPrefix}-brgy`}
              type="text"
              readOnly
              value={DEFAULT_BARANGAY}
              className={READONLY_CLASS}
            />
          )}
          <Err id={`${idPrefix}-brgy-err`} message={errors.barangay} />
        </div>

        <div>
          <label htmlFor={`${idPrefix}-city`} className={LABEL_CLASS}>
            City
            {isOutside && <span className="text-[#DC2626]"> *</span>}
          </label>
          {isOutside ? (
            <input
              id={`${idPrefix}-city`}
              type="text"
              value={value.outsideCity}
              onChange={(e) => onChange({ ...value, outsideCity: e.target.value })}
              placeholder="e.g., Mandaluyong"
              aria-invalid={errors.city ? true : undefined}
              className={INPUT_CLASS}
            />
          ) : (
            <input
              id={`${idPrefix}-city`}
              type="text"
              readOnly
              value={DEFAULT_CITY}
              className={READONLY_CLASS}
            />
          )}
          <Err id={`${idPrefix}-city-err`} message={errors.city} />
        </div>
      </div>
    </fieldset>
  );
}
