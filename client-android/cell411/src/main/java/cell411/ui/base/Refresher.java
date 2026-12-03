package cell411.ui.base;

class Refresher
  implements Runnable,
             BaseContext
{

  public Refresher()
  {
  }

  public void run()
  {
    //    if (smLastRefresh.get(mReloadable) != this)
    //    {
    //      return;
    //    }
    //
    //    if (mReloadable instanceof BaseFragment)
    //    {
    //      BaseFragment baseFragment = (BaseFragment) mReloadable;
    //      if (!baseFragment.isAdded())
    //      {
    //        return;
    //      }
    //    }
    //    if (mReloadable instanceof BaseActivity)
    //    {
    //      BaseActivity baseActivity = (BaseActivity) mReloadable;
    //      if (baseActivity != BaseApp.get().getCurrentActivity())
    //      {
    //        return;
    //      }
    //    }
    //    try
    //    {
    //      long before = 0;
    //      switch (mStep)
    //      {
    //        case 0:
    //          mReloadable.setLastReloadTime(before);
    //          mReloadable.loadData1();
    //          if (mReloadable.getLastReloadTime() == before)
    //          {
    //            String message = "Reloadable " + mReloadable + " failed to
    //            call super.loadData1";
    //            throw new RuntimeException(message);
    //          }
    //          break;
    //        case 1:
    //          mReloadable.setLastReloadTime(before);
    //          mReloadable.loadData2();
    //          if (mReloadable.getLastReloadTime() == before)
    //          {
    //            String message = "Reloadable " + mReloadable + " failed to
    //            call super.loadData2";
    //            throw new RuntimeException(message);
    //          }
    //          break;
    //        case 2:
    //          mReloadable.setLastReloadTime(before);
    //          mReloadable.loadData3();
    //          if (mReloadable.getLastReloadTime() == before)
    //          {
    //            String message = "Reloadable " + mReloadable + " failed to
    //            call super.loadData3";
    //            throw new RuntimeException(message);
    //          }
    //          break;
    //      }
    //    } catch (Exception e)
    //    {
    //      handleException("Refresh step#" + mStep, e);
    //      return;
    //    }
    //    ++mStep;
    //    switch(mStep) {
    //      case 1:
    //      case 3:
    //        smHandler.post(this);
    //        break;
    //      case 2:
    //        getExec().post(this);
    //        break;
    //    }
  }
}
