package cell411.enums;

public enum CellStatus
{
  INITIALIZING(""), OWNER("delete"), PENDING("resend"), JOINED("leave"),
  NOT_JOINED("join");

  //  DENIED(-1),
  //  PENDING(-1),
  //  UN_CHANGED(-1),
  CellStatus(String action)
  {
  }
}
