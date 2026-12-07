import { describe, expect, it } from 'vitest';

import { jobPreviewUrl } from './job-preview-url.ts';

describe('jobPreviewUrl', () => {
  it('is the job’s preview route with the revision as its cache key', () => {
    expect(jobPreviewUrl('job_0123456789', 7)).toBe('/jobs/job_0123456789/preview?rev=7');
    expect(jobPreviewUrl('job_0123456789', 8)).not.toBe(jobPreviewUrl('job_0123456789', 7));
  });
});
