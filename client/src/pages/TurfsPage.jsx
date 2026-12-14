import PageHeader from '../components/PageHeader/PageHeader';
import TurfDirectory from '../components/TurfDirectory/TurfDirectory';
import Button from '../components/Button/Button';
import { useAuth } from '../context/AuthContext';

export default function TurfsPage() {
  const { user } = useAuth();

  return (
    <>
      <PageHeader
        eyebrow="Live Venue Index"
        title="Find your pitch"
        subtitle="near you"
        description="Search by locality, sport, or browser GPS coordinates sorted nearest first via MongoDB 2dsphere."
        rightSlot={
          user ? (
            <Button variant="dark" compact to="/turfs/new">
              Add a turf
            </Button>
          ) : null
        }
      />
      <TurfDirectory title="All Turfs" />
    </>
  );
}
