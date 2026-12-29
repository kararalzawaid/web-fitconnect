import Link from "next/link";
import { AssessmentPhotoForm } from "./assessment-photo-form";

export default async function AssessmentPhotosPage({ params }: PageProps<"/assessments/[id]">) {
  const { id } = await params;
  return (
    <main className="frame assessments">
      <Link className="all-assessments" href="/assessments">‹ All assessments</Link>
      <h1>Assessment photos</h1>
      <AssessmentPhotoForm id={id} />
    </main>
  );
}
