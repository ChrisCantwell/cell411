"""Verify production fix acceptance and age without real coordinates or providers."""
from pathlib import Path
import subprocess,tempfile,unittest
ROOT=Path(__file__).resolve().parents[1]
class DeviceLocationTest(unittest.TestCase):
 def test_missing_fresh_stale_and_out_of_order(self):
  source=(ROOT/'cell411/src/main/java/cell411/services/DeviceLocationService.java').read_text()
  accept=source[source.index('  private synchronized void accept'):source.index('  @Override public synchronized void init')]
  age=source[source.index('  @Override public long locationAge'):source.index('  @Override public Location getLocation')].replace('@Override ','')
  harness='''public class DeviceLocationHarness {
 static class Location {long nanos;Location(long n){nanos=n;}long getElapsedRealtimeNanos(){return nanos;}}
 static class Value {Location l;Location get(){return l;}void set(Location n){l=n;}}
 Value fixes=new Value();
 ACCEPT
 AGE
 public static void main(String[] a){DeviceLocationHarness h=new DeviceLocationHarness();if(h.locationAge()!=Long.MAX_VALUE)throw new AssertionError();android.os.SystemClock.now=10000000000L;h.accept(new Location(9000000000L));if(h.locationAge()!=1000)throw new AssertionError();h.accept(new Location(1000000000L));if(h.locationAge()!=1000)throw new AssertionError();h.accept(null);if(h.locationAge()!=1000)throw new AssertionError();android.os.SystemClock.now=400000000000L;if(h.locationAge()<=300000)throw new AssertionError();}
}'''.replace('ACCEPT',accept).replace('AGE',age)
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);(root/'DeviceLocationHarness.java').write_text(harness);p=root/'android/os/SystemClock.java';p.parent.mkdir(parents=True);p.write_text('package android.os;public class SystemClock {public static long now;public static long elapsedRealtimeNanos(){return now;}}')
   subprocess.run(['javac',str(root/'DeviceLocationHarness.java'),str(p)],check=True);subprocess.run(['java','-cp',tmp,'DeviceLocationHarness'],check=True)
if __name__=='__main__':unittest.main()
