"use client";

import Orbit from "./Orbit";
import Places from "./Places";
import { useDistribution } from "../DistributionWorkspace";
import css from "./visitors.module.css";

/** Where guests come from: the channel that carried the link, and the region of the partner who shared it. */
export default function DistributionVisitorsPage() {
  const { report } = useDistribution();
  return <div className={css.pair}><Orbit key={`o${report.days}`} sources={report.sources} /><Places key={`p${report.days}`} regions={report.regions} /></div>;
}
