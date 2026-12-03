"""Exercise the production map with the self-registering aggregate contract."""
from pathlib import Path
import subprocess
import tempfile
import unittest
ROOT = Path(__file__).resolve().parents[1]
class AggregateMapTest(unittest.TestCase):
    def test_self_registering_factory(self):
        source = (ROOT/'liblogic/src/main/java/cell411/logic/AggMap.java').read_text()
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            files={
              'cell411/logic/AggMap.java':source,
              'cell411/logic/rel/Key.java':'package cell411.logic.rel; public class Key implements Comparable<Key>{public int compareTo(Key k){return this==k?0:Integer.compare(System.identityHashCode(this),System.identityHashCode(k));}}',
              'cell411/logic/rel/AggRel.java':'''package cell411.logic.rel; import cell411.logic.AggMap; public class AggRel {public static AggMap map; public static int creations; public static AggRel create(Key k){creations++;AggRel r=new AggRel();map.put(k,r);return r;}}''',
              'cell411/logic/RelationWatcher.java':'package cell411.logic; import cell411.logic.rel.*; public class RelationWatcher {static java.util.function.Function<Key,AggRel> mAggFactory=AggRel::create;}',
              'Harness.java':'''import cell411.logic.*;import cell411.logic.rel.*;public class Harness{public static void main(String[] a){AggMap m=new AggMap();AggRel.map=m;Key k=new Key();AggRel r=m.get(k);if(r==null||m.get(k)!=r||AggRel.creations!=1||m.size()!=1)throw new AssertionError();Key other=new Key();if(m.get(other)==r||m.size()!=2)throw new AssertionError();}}'''}
            for name,data in files.items():
                p=root/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(data)
            subprocess.run(['javac','-d',tmp,*[str(root/n) for n in files]],check=True)
            subprocess.run(['java','-cp',tmp,'Harness'],check=True)
if __name__=='__main__':unittest.main()
