const axios = require("axios");

const isWebUrl = (value) =>
  typeof value === "string" &&
  URL.canParse(value) &&
  ["http:", "https:"].includes(new URL(value).protocol);

// The existing numeric fields are annual USD. Keep shorter periods in their own units.
function payLabel(pay) {
  if (!pay?.currency || !pay.period) return null;
  const { min, max, currency, period } = pay;
  if (!(min > 0 || max > 0)) return null;
  const amount = min > 0 && max > 0
    ? (min === max ? min : `${min} – ${max}`)
    : min > 0 ? `From ${min}` : `Up to ${max}`;
  return `${amount} ${currency}/${period.toLowerCase()}`;
}

async function fetchFromTheJobsApi(role, country, sample) {
  const params = { limit: 10 };
  if (role) params.title = role;
  if (!sample) {
    params.country = country.toUpperCase();
    params.description = "text";
  }

  const url = sample
    ? "https://api.thejobsapi.com/v1/demo/jobs"
    : "https://api.thejobsapi.com/v1/jobs";
  const load = async (query) => {
    const { data } = await axios.get(url, {
      params: query,
      timeout: 10000,
      maxRedirects: 0,
      headers: sample
        ? {}
        : { Authorization: `Bearer ${process.env.THEJOBSAPI_KEY.trim()}` },
    });
    if (!Array.isArray(data?.jobs) || (sample && !Number.isInteger(data.sample?.size))) {
      throw new Error("Invalid job listings response");
    }
    return data;
  };

  let data = await load(params);
  let jobs = mapListings(data.jobs);
  // A page may have rows but no usable links. Follow at most one cursor.
  if (!sample && !jobs.length && data.next_cursor) {
    data = await load({ ...params, cursor: data.next_cursor });
    jobs = mapListings(data.jobs);
    if (!jobs.length && data.next_cursor) return { incomplete: true };
  }
  return { jobs, sampleSize: sample ? data.sample.size : undefined };
}

function mapListings(rows) {
  const jobs = [];
  for (const job of rows) {
    const url = [job?.apply_url, job?.url].find(isWebUrl);
    if (!url || !job.title || job.id == null) continue;

    // The existing cards display dollar amounts in thousands.
    const pay = job.salary?.period === "YEAR" && job.salary.currency === "USD"
      ? job.salary
      : null;
    jobs.push({
      id: String(job.id),
      title: job.title,
      company: job.organization || "Unknown",
      location: job.locations?.[0]?.label || (job.remote ? "Remote" : job.country),
      salary_label: pay ? null : payLabel(job.salary),
      salary_min: pay?.min > 0 ? pay.min : null,
      salary_max: pay?.max ?? null,
      description: (job.description_text || "").slice(0, 500),
      redirect_url: url,
      created: job.posted_at || job.first_seen_at,
    });
  }
  return jobs;
}

module.exports = { fetchFromTheJobsApi };
