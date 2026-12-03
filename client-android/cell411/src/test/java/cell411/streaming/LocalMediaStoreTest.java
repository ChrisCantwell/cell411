package cell411.streaming;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.util.List;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public final class LocalMediaStoreTest {
  @Rule
  public final TemporaryFolder tmp = new TemporaryFolder();

  private File write(File dir, String name, int bytes, long modified) throws Exception {
    //noinspection ResultOfMethodCallIgnored
    dir.mkdirs();
    File f = new File(dir, name);
    try (FileOutputStream out = new FileOutputStream(f)) {
      out.write(new byte[bytes]);
    }
    assertTrue(f.setLastModified(modified));
    return f;
  }

  @Test
  public void listCombinesBothDirsNewestFirstMediaOnly() throws Exception {
    File pictures = tmp.getRoot();
    File movies = new File(tmp.getRoot(), "movies-base");
    File pDir = LocalMediaStore.directory(new File(pictures, "Pictures"));
    File mDir = LocalMediaStore.directory(new File(movies, "Movies"));
    File photoOld = write(pDir, "photo-1.jpg", 10, 1_000_000L);
    File videoNew = write(mDir, "stream-1.mp4", 10, 3_000_000L);
    File photoNew = write(pDir, "photo-2.jpg", 10, 2_000_000L);
    write(pDir, "notes.txt", 5, 4_000_000L);

    List<LocalMediaStore.Item> items =
        LocalMediaStore.list(new File(pictures, "Pictures"), new File(movies, "Movies"));
    assertEquals(3, items.size());
    assertEquals(videoNew, items.get(0).file);
    assertEquals(photoNew, items.get(1).file);
    assertEquals(photoOld, items.get(2).file);
    assertEquals(LocalMediaStore.Kind.VIDEO, items.get(0).kind);
    assertEquals(LocalMediaStore.Kind.PHOTO, items.get(1).kind);
  }

  @Test
  public void kindDetectionByExtension() {
    assertEquals(LocalMediaStore.Kind.VIDEO,
        LocalMediaStore.kindOf(new File("a.MP4")));
    assertEquals(LocalMediaStore.Kind.VIDEO,
        LocalMediaStore.kindOf(new File("a.3gp")));
    assertEquals(LocalMediaStore.Kind.PHOTO,
        LocalMediaStore.kindOf(new File("a.jpg")));
    assertEquals(LocalMediaStore.Kind.PHOTO,
        LocalMediaStore.kindOf(new File("a.PNG")));
  }

  @Test
  public void missingDirsYieldEmptyList() {
    assertTrue(LocalMediaStore.list(null, null).isEmpty());
    assertTrue(LocalMediaStore.list(new File(tmp.getRoot(), "x"),
        new File(tmp.getRoot(), "y")).isEmpty());
  }

  @Test
  public void newCaptureFileNamesAndCreatesDir() {
    File pictures = new File(tmp.getRoot(), "Pictures");
    File dest = LocalMediaStore.newCaptureFile(pictures, "photo", "jpg");
    assertTrue(dest.getName().startsWith("photo-"));
    assertTrue(dest.getName().endsWith(".jpg"));
    assertEquals(LocalMediaStore.directory(pictures), dest.getParentFile());
    assertTrue(dest.getParentFile().isDirectory());
  }

  @Test
  public void persistCopyCopiesBytes() throws Exception {
    File src = write(tmp.getRoot(), "src.jpg", 300, 1L);
    File dest = new File(tmp.getRoot(), "dest.jpg");
    LocalMediaStore.persistCopy(src, dest);
    assertEquals(src.length(), dest.length());
    try (FileInputStream a = new FileInputStream(src);
         FileInputStream b = new FileInputStream(dest)) {
      int ca;
      while ((ca = a.read()) != -1) {
        assertEquals(ca, b.read());
      }
    }
  }

  @Test
  public void totalsHumanSizesAndDelete() throws Exception {
    File pDir = LocalMediaStore.directory(new File(tmp.getRoot(), "Pictures"));
    File f = write(pDir, "a.jpg", 1536, 1L);
    write(pDir, "b.mp4", 1536, 2L);
    List<LocalMediaStore.Item> items =
        LocalMediaStore.list(new File(tmp.getRoot(), "Pictures"), null);
    assertEquals(3072, LocalMediaStore.totalBytes(items));
    assertEquals("512 B", LocalMediaStore.humanSize(512));
    assertEquals("2.0 KB", LocalMediaStore.humanSize(2048));
    assertEquals("1.5 MB", LocalMediaStore.humanSize((long) (1.5 * 1024 * 1024)));
    assertEquals("1.50 GB", LocalMediaStore.humanSize((long) (1.5 * 1024 * 1024 * 1024)));
    assertTrue(LocalMediaStore.deleteQuietly(f));
    assertFalse(f.exists());
    assertFalse(LocalMediaStore.deleteQuietly(pDir));
    assertFalse(LocalMediaStore.deleteQuietly(null));
  }
}
