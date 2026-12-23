import { ChangelogPanel } from '../components/admin/ChangelogPanel';

export function ChangelogPage() {
  return (
    <div className="mx-auto max-w-[1280px] border-x border-line-subtle">
      <ChangelogPanel readOnly />
    </div>
  );
}
