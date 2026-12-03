package cell411.ui.widget;

import android.view.View;
import android.widget.EditText;
import android.widget.TextView;

import androidx.appcompat.widget.AppCompatSpinner;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import cell411.model.CountryCodes;
import cell411.model.CountryInfo;

/**
 * Created by Sachin on 14-07-2017.
 */
public class UtilityMethods
{
  public static void setPhoneAndCountryCode(String mobileNumber,
                                            View etMobileNumber,
                                            AppCompatSpinner spCountryCode,
                                            ArrayList<CountryInfo> list)
  {
    if (mobileNumber != null && !mobileNumber.isEmpty()) {
      // if number matches the character of the country code
      //mobileNumber = mobileNumber.replaceAll("[-\\[\\]^/,'*:
      // .!><~@+#$%=?|\"\\\\()]+", "")
      // .replaceAll(" ", "");
      mobileNumber = mobileNumber.replaceAll("[\\D]+", "");
      String countryCodeBasedOnLocale = Locale.getDefault().getCountry();
      String dialingCodeBasedOnLocale = null;
      int index = 0;
      for (int i = 0; i < list.size(); i++) {
        if (countryCodeBasedOnLocale.equalsIgnoreCase(list.get(i).shortCode)) {
          index = i;
          dialingCodeBasedOnLocale = list.get(i).dialingCode;
          break;
        }
      }
      // check if the country code is included in the phone number field
      if (dialingCodeBasedOnLocale != null &&
        mobileNumber.startsWith(dialingCodeBasedOnLocale))
      {
        // country code is included in the phone field, so it should be split
        // into
        // separate country code and phone number
        int countryCodeLength = dialingCodeBasedOnLocale.length();
        mobileNumber = mobileNumber.substring(countryCodeLength);
        spCountryCode.setSelection(index);
      } else {
        for (int i = 0; i < list.size(); i++) {
          // check if the country code is included in the phone number field
          if (mobileNumber.startsWith(list.get(i).dialingCode)) {
            // country code is included in the phone field, so it should be
            // split into
            // separate country code and phone number
            int countryCodeLength = list.get(i).dialingCode.length();
            mobileNumber = mobileNumber.substring(countryCodeLength);
            spCountryCode.setSelection(i);
            break;
          }
        }
      }
      setText(etMobileNumber, mobileNumber);
    }
  }

  private static void setText(View view, String text)
  {
    if (view instanceof EditText) {
      ((EditText) view).setText(text);
    } else if (view instanceof TextView) {
      ((TextView) view).setText(text);
    } else {
      throw new RuntimeException("Unexpected View: view");
    }
  }

  public static int getDefaultCountryCodeIndex(ArrayList<CountryInfo> list)
  {
    String country = Locale.getDefault().getCountry();
    int index = 228;
    for (int i = 0; i < list.size(); i++) {
      if (country.equalsIgnoreCase(list.get(i).shortCode)) {
        index = i;
        break;
      }
    }
    return index;
  }

  public static void initializeCountryCodeList(List<CountryInfo> list)
  {
    CountryInfo us = null;
    for (int i = 0; i < CountryCodes.countryNameCodesArray.length; i++) {
      Locale loc = new Locale("", CountryCodes.countryNameCodesArray[i]);
      CountryInfo info = new CountryInfo(loc.getDisplayCountry(),
        String.valueOf(CountryCodes.countryCodesArray[i]),
        CountryCodes.countryNameCodesArray[i]);
      if (CountryCodes.countryNameCodesArray[i].equals("US")) {
        us = info;
      } else {
        list.add(info);
      }
    }
    list.sort((lhs, rhs) -> lhs.name.compareToIgnoreCase(rhs.name));
    if (us != null) {
      list.add(0, us);
    }
  }
}

