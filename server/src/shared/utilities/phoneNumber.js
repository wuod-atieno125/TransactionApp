"use strict";

const KENYAN_MOBILE_PHONE_RE = /^(?:\+?254|0)(?:7|1)[0-9]{8}$/;

function normalizePhoneInput(value) {
  return typeof value === "string"
    ? value.trim().replace(/[\s().-]/g, "")
    : "";
}

function isKenyanMobilePhone(value) {
  return typeof value === "string" &&
    KENYAN_MOBILE_PHONE_RE.test(normalizePhoneInput(value));
}

function normalizeKenyanMobilePhone(value) {
  if (!isKenyanMobilePhone(value)) return "";

  const digits = normalizePhoneInput(value).replace("+", "");
  if (digits.startsWith("254")) return digits;
  if (digits.startsWith("0")) return `254${digits.slice(1)}`;
  return `254${digits}`;
}

function getKenyanMobilePhoneVariants(value) {
  const canonical = normalizeKenyanMobilePhone(value);
  if (!canonical) return [];

  const local = `0${canonical.slice(3)}`;
  return [...new Set([canonical, local, `+${canonical}`])];
}

module.exports = {
  isKenyanMobilePhone,
  normalizePhoneInput,
  normalizeKenyanMobilePhone,
  getKenyanMobilePhoneVariants,
};
