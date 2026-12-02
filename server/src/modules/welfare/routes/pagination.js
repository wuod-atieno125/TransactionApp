function parseIntegerParam(value) {
  if (value === undefined || value === "") return null;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return NaN;

  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : NaN;
}

function getPagination({ limit, offset }) {
  const parsedLimit = parseIntegerParam(limit);
  const parsedOffset = parseIntegerParam(offset);

  if (
    Number.isNaN(parsedLimit) ||
    Number.isNaN(parsedOffset) ||
    (parsedLimit !== null && parsedLimit < 1) ||
    (parsedOffset !== null && parsedOffset < 0)
  ) {
    return { error: "Invalid pagination parameters." };
  }

  return {
    limit: parsedLimit === null ? 50 : Math.min(parsedLimit, 100),
    offset: parsedOffset === null ? 0 : parsedOffset,
  };
}

module.exports = { getPagination };
