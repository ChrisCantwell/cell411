"""Execute the production signup method with isolated Java service doubles."""
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]

class SignupSessionTest(unittest.TestCase):
    def test_signup_session_lifecycle(self):
        source = (ROOT / "lex/src/main/java/com/parse/http/ParseSyncUtils.java").read_text()
        start = source.index("  public static ParseUser signUp(ParseUser user)")
        end = source.index("  @Nonnull", start)
        method = source[start:end]
        harness = r"""
import java.util.*;
public class SignupSessionHarness {
 static boolean succeed=true, loginFail=false; static int logins;
 static class ParseUser {
   HashMap<String,Object> getEstimatedData() {
     HashMap<String,Object> m=new HashMap<>();
     m.put("username","test@example.invalid"); m.put("password","test-only"); return m;
   }
 }
 static class CurrentData {
   static ParseUser user; static ParseUser getCurrentUser(){return user;}
   static void setCurrentUser(ParseUser u){user=u;}
 }
 static class ParseCloud {
   static HashMap<String,Object> run(String n, Object p){
     HashMap<String,Object> m=new HashMap<>(); m.put("success",succeed);
     m.put("user",new ParseUser()); m.put("message","signup rejected");return m;
   }
 }
 static class ParseException extends RuntimeException {
   static final int OTHER_CAUSE=1; ParseException(int c,String m){super(m);}
 }
 static void logIn(String u,String p,Object callback){
   if(!"test@example.invalid".equals(u)||!"test-only".equals(p))throw new AssertionError();
   logins++;if(loginFail)throw new ParseException(1,"login rejected");
   CurrentData.user=new ParseUser();
 }
 METHOD
 public static void main(String[] args){
   ParseUser result=signUp(new ParseUser());
   if(logins!=1||result!=CurrentData.user)throw new AssertionError("session not established");
   CurrentData.user=null;succeed=false;
   try{signUp(new ParseUser());throw new AssertionError();}catch(ParseException expected){}
   if(logins!=1||CurrentData.user!=null)throw new AssertionError("failed signup authenticated");
   succeed=true;loginFail=true;
   try{signUp(new ParseUser());throw new AssertionError();}catch(ParseException expected){}
   if(CurrentData.user!=null)throw new AssertionError("failed login published user");
   System.out.println("signup/session success, signup rejection, login failure: PASS");
 }
}
""".replace("METHOD", method)
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"SignupSessionHarness.java"
            path.write_text(harness)
            subprocess.run(["javac",str(path)],check=True)
            subprocess.run(["java","-cp",tmp,"SignupSessionHarness"],check=True)

if __name__ == "__main__":
    unittest.main()
