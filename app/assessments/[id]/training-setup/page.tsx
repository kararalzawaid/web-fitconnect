import Link from "next/link";
import { TrainingSetupForm } from "./training-setup-form";

export default async function TrainingSetupPage({ params }: PageProps<"/assessments/[id]/training-setup">) {
  const { id } = await params;
  return (
    <main className="frame assessments training-setup">
      <Link className="all-assessments" href={`/assessments/${encodeURIComponent(id)}`}>‹ Back to assessment</Link>
      <h1>Training setup</h1>
      <TrainingSetupForm id={id} />
    </main>
  );
}
