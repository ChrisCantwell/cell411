/*
 * Copyright (c) 2015-present, Parse, LLC.
 * All rights reserved.
 *
 * This source code is licensed under the BSD-style license found in the
 * LICENSE file in the root directory of this source tree. An additional grant
 * of patent rights can be found in the PATENTS file in the same directory.
 */

package com.parse;

import com.parse.callback.FunctionCallback;
import com.parse.http.ParseSyncUtils;
import com.parse.model.ParseObject;

import java.util.List;
import java.util.Map;

import javax.annotation.Nonnull;

/**
 * The ParseCloud class defines provides methods for interacting with Parse Cloud Functions. A Cloud
 * Function can be called with {@link # callFunctionInBackground(String, Map, FunctionCallback)}
 * using a {@link FunctionCallback}. For example, this sample code calls the "validateGame" Cloud
 * Function and calls processResponse if the call succeeded and handleError if it failed.
 * <p>
 * <pre>
 * ParseCloud.callFunctionInBackground("validateGame", parameters, new FunctionCallback<Object>() {
 *      public void done(Object object, ParseException e) {
 *        if (e == null) {
 *          processResponse(object);
 *        } else {
 *          handleError();
 *        }
 *      }
 * }
 * </pre>
 * <p>
 * Using the callback methods is usually preferred because the network operation will not block the
 * calling thread. However, in some cases it may be easier to use the
 * {@link #run(String, Map)} call which do block the calling thread. For example, if your
 * application has already spawned a background task to perform work, that background task could use
 * the blocking calls and avoid the code complexity of callbacks.
 */
public final class ParseCloud {

  private ParseCloud() {
    // do nothing
  }

  /* package for test */
  //  public static ParseCloudCodeController getCloudCodeController() {
  //    return ParseCorePlugins.get().getCloudCodeController();
  //  }

  /**
   * Calls a cloud function.
   *
   * @param name   The cloud function to call.
   * @param params The parameters to send to the cloud function. This map can contain anything
   *               that could
   *               be placed in a ParseObject except for ParseObjects themselves.
   * @return The result of the cloud call. Result may be a @{link Map}&lt; {@link String}, ?&gt;,
   * {@link ParseObject}, {@link List}&lt;?&gt;, or any type that can be set as a field in a
   * ParseObject.
   * @throws ParseException exception
   */
  public static <T> T run(@Nonnull String name, @Nonnull Map<String, ?> params)
    throws ParseException
  {
    return ParseSyncUtils.run(name, params);
  }

}

