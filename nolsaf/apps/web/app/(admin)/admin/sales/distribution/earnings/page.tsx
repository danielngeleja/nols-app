"use client";

import { useDistribution } from "../DistributionWorkspace";
import ReferralReview from "../ReferralReview";
import ServiceLines from "../ServiceLines";

/** What partners earn on each line, the switch and cap over all of it, and earnings held for review. */
export default function DistributionEarningsPage() {
  const { report, reload } = useDistribution();
  return <>
    <ReferralReview onChanged={() => void reload()} />
    {report.lines?.length ? <ServiceLines lines={report.lines} earning={report.earning || null} onChanged={() => void reload()} /> : null}
  </>;
}
