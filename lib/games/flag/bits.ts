/** The big button's state as one number: at home 1, with the flag 2, in reach 4, robbed 8. */
export const flagBits = (m: {
  home: boolean;
  carrying: boolean;
  inReach: boolean;
  robbed: boolean;
}) => (m.home ? 1 : 0) | (m.carrying ? 2 : 0) | (m.inReach ? 4 : 0) | (m.robbed ? 8 : 0);
